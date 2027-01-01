import asyncio
import hashlib
import os
import re
import shutil
import stat
import threading
import time
from pathlib import Path

import decky
import eden_saves
import rtc_formats
from services import emulator_service, wii_saves, xbox_saves
from utils import (
    atomic_file,
    child_owner,
    ensure_dir,
    is_game_id,
    is_newer_schema,
    keep_game_id,
    load_json_file,
    open_dir,
    read_store_file,
    save_json_file,
    to_int,
    user_file_target,
)

ROOT = "save-backups"
META = "backup.json"
SCHEMA_VERSION = 1
KEPT = 10
REASONS = ("launch", "couch", "link", "stream", "end", "mid", "wii-copy-back", "restore", "rtc",
           "folder", "folder-copy")
CLOCK_SYSTEMS = (4, 6)
TRIGGERS = ("play", "together", "restore")
STEADY_SECONDS = 5
STEADY_TRIES = 3
OFF_RECHECK_MINUTES = 5
ENDED_WAIT_SECONDS = 30
TMP_SUFFIX = ".cheevodeck-tmp"
RUNNING_NAMES = (b"retroarch", b"dolphin-emu")
PUTS_BACK = ("restore", "folder")
OWN_FOLDERS = ("azahar", "eden")
DRIVES = ("xemu",)

_GROUP = re.compile(r"[a-z0-9_]{1,64}(-[a-z0-9_]{1,64}){0,2}")
_STAMP = re.compile(r"(\d{14})-(" + "|".join(re.escape(reason) for reason in REASONS) + r")")
_SHA = re.compile(r"[0-9a-f]{64}")
_CORE = re.compile(r"[a-z0-9_]{1,64}")
_TITLE = re.compile(r"[0-9a-f]{16}")
_USER = re.compile(r"[0-9a-f]{32}")
_XBOX = re.compile(r"(3[0-9]|[46][1-9a-f]|[57][0-9a]){2}[0-9a-f]{4}")
_MATCH = re.compile(r"[0-9A-Z]{2}-[0-9A-Z]{4}-")


class SaveBackups:

    def __init__(self, *, runtime_dir, settings_store, game_settings):
        self._root = Path(runtime_dir) / ROOT
        self._settings_store = settings_store
        self._game_settings = game_settings
        self._follows = {}
        self._lock = threading.RLock()
        self._restoring = threading.Lock()
        self.touch = keep_game_id
        self.flush_drive = lambda _path: False
        self.ended = None

    def _debug(self, message: str, *args) -> None:
        try:
            on = self._settings_store.get_debug_logging(self._settings_store.load_config())
        except Exception:
            on = False
        if on:
            decky.logger.info("save backups: " + message, *args)

    def has_backups(self, game_id: int) -> bool:
        game_id = self.touch("save_backups", game_id)
        try:
            return is_game_id(game_id) and any(_GROUP.fullmatch(name) for name in os.listdir(self._root / str(game_id)))
        except OSError:
            return False

    def _wanted(self, target: dict, trigger: str) -> bool:
        game_id = target["gameId"]
        if trigger not in TRIGGERS or (game_id != 0 and not is_game_id(game_id)):
            return False
        cfg = self._settings_store.load_config()
        play_on = cfg.get("playBackups", True) is not False
        together_on = cfg.get("playTogetherBackups", True) is not False
        if trigger == "play" and not play_on:
            return False
        if trigger == "together" and not together_on:
            return False
        if trigger == "restore" and not (play_on or together_on):
            return False
        if self._game_settings.console_off(target.get("systemId", 0)):
            return False
        return game_id == 0 or not self._game_settings.get(game_id)["off"]

    def restore_backs_up(self, game_id: int, system_id: int) -> bool:
        return self._wanted({"gameId": game_id, "systemId": system_id}, "restore")

    def back_up(self, target: dict, reason: str, trigger: str, spare: str = "") -> bool:
        if target["emulator"] == "eden" and "core" not in target:
            return all([self.back_up(one, reason, trigger, spare) for one in eden_saves.each_save(target)
                        if _played(one, reason)])
        target = {**target, "gameId": self.touch("save_backups", target["gameId"])}
        game_id = target["gameId"]
        group = group_name(target)
        if reason not in REASONS or group is None or not self._wanted(target, trigger):
            return True
        if target["emulator"] in DRIVES:
            return self._back_up_drive(target, group, reason, spare)
        reads = target["paths"]
        if reason == "mid":
            if "live" in target:
                live = target["live"]()
                if live is None:
                    self._debug("%s has no session save to copy yet", game_id)
                    return True
                reads = [live]
            if not _steady(reads):
                self._debug("%s's save is still being written, no mid-session copy this time", game_id)
                return True
        with self._lock:
            own = target["emulator"] in OWN_FOLDERS
            look_again = reason == "mid" and own
            started = time.time() if look_again else 0
            try:
                sources = _snapshot(target["paths"], reads, target.get("match", ""), own)
                if look_again and sources and _just_written([source["path"] for source in sources], started):
                    self._debug("%s's save was written while it was copied, no mid-session copy this time", game_id)
                    return True
            except (OSError, wii_saves.Refused) as e:
                decky.logger.warning("save backups: couldn't read the save for %s (%s)", game_id, type(e).__name__)
                return False
            return self._store(target, group, reason, sources, spare)

    def _back_up_drive(self, target: dict, group: str, reason: str, spare: str) -> bool:
        game_id = target["gameId"]
        try:
            if reason == "mid":
                sources = xbox_saves.live(target, self.flush_drive)
            else:
                sources = xbox_saves.snapshot(target, wait=reason == "end", held=reason in PUTS_BACK)
        except xbox_saves.BadSave as e:
            decky.logger.warning("save backups: the save of %s can't be read, no copy of it (%s)", game_id, e)
            return reason in PUTS_BACK
        except xbox_saves.ERRORS as e:
            decky.logger.warning("save backups: couldn't read the save for %s (%s: %s)", game_id, type(e).__name__, e)
            return False
        if not sources:
            self._debug("%s has no save to copy now (%s)", game_id, reason)
        return self._store(target, group, reason, sources, spare)

    def keep(self, target: dict, tree: dict, reason: str) -> bool:
        target = {**target, "gameId": self.touch("save_backups", target["gameId"])}
        group = group_name(target)
        if group is None or not self._wanted(target, "restore"):
            return True
        return self._store(target, group, reason, xbox_saves.source(target["paths"][0], target["title"], tree), "")

    def _store(self, target: dict, group: str, reason: str, sources, spare: str) -> bool:
        if not sources:
            return True
        game_id = target["gameId"]
        with self._lock:
            folder = self._root / str(game_id) / group
            newest = self._newest(folder, self._own_backups(folder, target))
            if reason != "restore" and newest is not None and _same(newest["sources"], sources):
                self._debug("%s's save hasn't changed since the last backup (%s)", game_id, reason)
                return True
            try:
                self._write(folder, target, reason, sources)
            except (OSError, wii_saves.Refused) as e:
                decky.logger.warning("save backups: couldn't back up the save for %s (%s)", game_id, type(e).__name__)
                return False
            decky.logger.info("save backups: backed up %s (%s, %s)", game_id, group, reason)
            self._prune(folder, self._own_backups(folder, target), spare)
        return True

    def _write(self, folder: Path, target: dict, reason: str, sources: list) -> None:
        ensure_dir(folder)
        moment = int(time.time())
        names = self._backups_in(folder)
        if names:
            try:
                last = int(time.mktime(time.strptime(names[-1][:14], "%Y%m%d%H%M%S")))
            except (ValueError, OverflowError):
                last = 0
            moment = max(moment, last + 1)
        name = f"{time.strftime('%Y%m%d%H%M%S', time.localtime(moment))}-{reason}"
        building = folder / f".{name}{TMP_SUFFIX}"
        if os.path.lexists(building) and not self._remove(building):
            raise wii_saves.Refused("a half-built backup is in the way")
        ensure_dir(building)
        try:
            for source in sources:
                if source["kind"] == "file":
                    _write_bytes(building / source["file"], source["data"])
                    continue
                for relative, data in source["files"].items():
                    path = building / source["file"] / relative
                    ensure_dir(path.parent)
                    _write_bytes(path, data)
                for relative in source.get("dirs", ()):
                    ensure_dir(building / source["file"] / relative)
            save_json_file(building / META, {
                "schemaVersion": SCHEMA_VERSION,
                "raGameId": target["gameId"],
                "systemId": target.get("systemId", 0),
                "emulator": target["emulator"],
                "install": target.get("install", ""),
                "core": target.get("core", ""),
                "coreName": target.get("coreName", ""),
                "title": target.get("title", ""),
                "reason": reason,
                "at": int(moment),
                "sources": [_recorded(source) for source in sources],
            }, compact=True)
            if not self._inside(folder):
                raise wii_saves.Refused("the backup folder is a link")
            os.rename(building, folder / name)
        except BaseException:
            self._remove(building)
            raise

    def _backups_in(self, folder: Path) -> list:
        try:
            return sorted(name for name in os.listdir(folder) if _STAMP.fullmatch(name))
        except OSError:
            return []

    def _own_backups(self, folder: Path, target: dict) -> list:
        names = self._backups_in(folder)
        if target["emulator"] not in OWN_FOLDERS + DRIVES:
            return names
        parent = os.path.dirname(target["paths"][0])
        metas = {name: self._meta(folder / name) for name in names}
        return [name for name in names if metas[name] is None
                or os.path.dirname(metas[name]["sources"][0]["path"]) == parent]

    def _newest(self, folder: Path, names: list):
        for name in reversed(names):
            meta = self._meta(folder / name)
            if meta is not None:
                return meta
        return None

    def _prune(self, folder: Path, names: list, spare: str) -> None:
        extra = len(names) - KEPT
        for name in names:
            if extra <= 0:
                break
            if name != spare:
                self._remove(folder / name)
                extra -= 1

    def _inside(self, path: Path) -> bool:
        try:
            parts = path.relative_to(self._root).parts
        except ValueError:
            return False
        level = self._root
        for part in (None, *parts):
            if part is not None:
                level = level / part
            try:
                if stat.S_ISLNK(os.lstat(level).st_mode):
                    return False
            except FileNotFoundError:
                return True
        return True

    def _remove(self, path: Path) -> bool:
        if not self._inside(path):
            decky.logger.warning("save backups: refusing to remove %s, a folder on its way is a link", path.name)
            return False
        try:
            if not os.path.lexists(path):
                return True
            shutil.rmtree(path)
            return True
        except OSError as e:
            decky.logger.warning("save backups: couldn't remove %s (%s)", path.name, type(e).__name__)
            return False

    def _meta(self, folder: Path):
        raw = load_json_file(folder / META, None)
        if not isinstance(raw, dict) or is_newer_schema(raw, SCHEMA_VERSION):
            return None
        game_id, reason, at, sources = raw.get("raGameId"), raw.get("reason"), raw.get("at"), raw.get("sources")
        if type(game_id) is not int or reason not in REASONS or type(at) is not int or not isinstance(sources, list):
            return None
        cleaned = []
        for source in sources:
            if not isinstance(source, dict):
                return None
            path, file, kind, sha = source.get("path"), source.get("file"), source.get("kind"), source.get("sha256")
            if not (isinstance(path, str) and path.startswith("/") and isinstance(file, str) and _plain_name(file)
                    and kind in ("file", "folder", "files") and isinstance(sha, str) and _SHA.fullmatch(sha)):
                return None
            match = source.get("match")
            if kind == "files" and not (isinstance(match, str) and _MATCH.fullmatch(match)):
                return None
            cleaned.append({"path": path, "file": file, "kind": kind, "sha256": sha, "match": match or ""})
        if not cleaned:
            return None
        texts = {key: raw.get(key) if isinstance(raw.get(key), str) else "" for key in
                 ("emulator", "install", "core", "coreName", "title")}
        system_id = raw.get("systemId") if type(raw.get("systemId")) is int else 0
        return {"raGameId": game_id, "systemId": system_id, "reason": reason, "at": at, "sources": cleaned, **texts}

    def follow(self, key: str, target: dict, trigger: str) -> None:
        self.forget(key)
        self._follows[key] = (target, trigger, asyncio.ensure_future(self._mid_session(target, trigger)))

    async def _mid_session(self, target: dict, trigger: str) -> None:
        while True:
            settings = await asyncio.to_thread(self._game_settings.get, target["gameId"])
            minutes = 0 if settings["off"] else settings["interval"]
            await asyncio.sleep((minutes or OFF_RECHECK_MINUTES) * 60)
            if minutes:
                await asyncio.to_thread(self.back_up, target, "mid", trigger)

    async def end(self, key: str) -> None:
        found = self._follows.pop(key, None)
        if found is None:
            return
        target, trigger, task = found
        task.cancel()
        await asyncio.to_thread(self.back_up, target, "end", trigger)
        if self.ended is not None:
            await asyncio.wait([asyncio.ensure_future(self.ended(target))], timeout=ENDED_WAIT_SECONDS)

    def forget(self, key: str) -> None:
        found = self._follows.pop(key, None)
        if found is not None:
            found[2].cancel()

    def stop_timer(self, key: str) -> None:
        found = self._follows.get(key)
        if found is not None:
            found[2].cancel()

    def stop(self) -> None:
        for key in list(self._follows):
            self.forget(key)

    def list_game(self, game_id: int) -> list:
        base = self._root / str(game_id)
        try:
            groups = sorted(name for name in os.listdir(base) if _GROUP.fullmatch(name))
        except OSError:
            return []
        listed = []
        for group in groups:
            rows, label, core, who = [], "", "", ""
            for name in reversed(self._backups_in(base / group)):
                meta = self._meta(base / group / name)
                if meta is None or meta["raGameId"] != game_id:
                    continue
                label = label or group_label(meta)
                core = core or meta["core"]
                who = who or (meta["coreName"] if meta["emulator"] == "eden" else "")
                rows.append({"id": f"{group}/{name}", "at": meta["at"], "reason": meta["reason"],
                             "clock": _clock_of(base / group / name, meta)})
            if rows:
                if group.startswith("eden-") and core != eden_saves.NOBODY:
                    who = who or core[:8].upper()
                listed.append({"group": group, "label": label, "core": core, "backups": rows, "who": who})
        names = [(row["label"], row["who"]) for row in listed]
        labels = [label for label, _who in names]
        for row in listed:
            who = row["who"]
            if not who or (who == row["core"][:8].upper() and labels.count(row["label"]) < 2):
                continue
            if names.count((row["label"], who)) > 1:
                who = f"{who} · {row['core'][:8].upper()}"
            row["label"] = f"{row['label']} · {who}"
        return listed

    def system_of(self, game_id: int) -> int:
        base = self._root / str(game_id)
        try:
            groups = sorted(name for name in os.listdir(base) if _GROUP.fullmatch(name))
        except OSError:
            return 0
        for group in groups:
            meta = self._newest(base / group, self._backups_in(base / group))
            if meta is not None and meta["systemId"]:
                return meta["systemId"]
        return 0

    def restore(self, game_id: int, backup_id: str) -> dict:
        if self.touch("save_backups", game_id) != game_id:
            return {"ok": False, "error": "gone"}
        group, _sep, name = str(backup_id).partition("/")
        if not is_game_id(game_id) or not _GROUP.fullmatch(group) or not _STAMP.fullmatch(name):
            return {"ok": False, "error": "gone"}
        if emulator_running() or own_running([group]):
            return {"ok": False, "error": "running"}
        if group.split("-")[0] in DRIVES:
            return self._restore_drive(game_id, group, name)
        with self._lock:
            folder = self._root / str(game_id) / group / name
            meta = self._meta(folder) if self._inside(folder) else None
            if meta is None or meta["raGameId"] != game_id:
                return {"ok": False, "error": "gone"}
            for source in meta["sources"]:
                path = _place(meta, source)
                where = path if source["kind"] == "files" else os.path.dirname(path)
                if meta["emulator"] == "azahar":
                    where = os.path.dirname(where)
                if not os.path.isdir(where):
                    return {"ok": False, "error": "missing_folder"}
            target = {"gameId": game_id, "systemId": meta["systemId"], "emulator": meta["emulator"],
                      "install": meta["install"], "core": meta["core"], "coreName": meta["coreName"],
                      "title": meta["title"], "paths": [Path(source["path"]) for source in meta["sources"]]}
            match = next((source["match"] for source in meta["sources"] if source["match"]), "")
            if match:
                target["match"] = match
            if group_name(target) != group:
                return {"ok": False, "error": "gone"}
            if meta["emulator"] == "eden" and eden_saves.moved(target):
                return {"ok": False, "error": "missing_folder"}
            owner = child_owner()
            try:
                stored = {}
                for source in meta["sources"]:
                    held = folder / source["file"]
                    if source["kind"] == "file":
                        stored[source["file"]] = wii_saves.read_plain(held)
                    elif source["kind"] == "files":
                        stored[source["file"]] = {entry: wii_saves.read_plain(held / entry)
                                                  for entry in _gci_names(held, source["match"])}
                    else:
                        wii_saves.contents(held)
                for source in meta["sources"]:
                    if source["kind"] == "folder" and not os.path.lexists(source["path"]):
                        user_file_target(os.path.dirname(source["path"]), owner)
                    else:
                        user_file_target(source["path"], owner)
            except (OSError, wii_saves.Refused) as e:
                decky.logger.warning("save backups: won't restore %s for %s (%s: %s)", name, game_id,
                                     type(e).__name__, e)
                return {"ok": False, "error": "failed"}
            if not self.back_up(target, "restore", "restore", spare=name):
                return {"ok": False, "error": "failed"}
            try:
                for source in meta["sources"]:
                    path = Path(_place(meta, source))
                    if source["kind"] == "file":
                        _put_file(path, stored[source["file"]])
                    elif source["kind"] == "files":
                        _put_files(path, source["match"], stored[source["file"]])
                    else:
                        if not os.path.lexists(path):
                            ensure_dir(path, trusted=path.parent)
                        if meta["emulator"] in OWN_FOLDERS:
                            _swap_in(folder / source["file"], path)
                        else:
                            wii_saves.match_folder(folder / source["file"], path, exact=True)
            except (OSError, wii_saves.Refused) as e:
                decky.logger.warning("save backups: couldn't restore %s for %s (%s: %s)", name, game_id,
                                     type(e).__name__, e)
                return {"ok": False, "error": "failed"}
        decky.logger.info("save backups: restored %s/%s for %s", group, name, game_id)
        return {"ok": True}

    def _restore_drive(self, game_id: int, group: str, name: str) -> dict:
        folder = self._root / str(game_id) / group / name
        meta = self._meta(folder) if self._inside(folder) else None
        if meta is None or meta["raGameId"] != game_id:
            return {"ok": False, "error": "gone"}
        source = meta["sources"][0]
        target = {"gameId": game_id, "systemId": meta["systemId"], "emulator": meta["emulator"],
                  "install": meta["install"], "title": meta["title"], "paths": [Path(source["path"])]}
        if group_name(target) != group or source["file"] != meta["title"]:
            return {"ok": False, "error": "gone"}
        marks = load_json_file(folder / META, {})["sources"][0].get("marks")
        try:
            tree = xbox_saves.stored(folder / source["file"], marks)
        except xbox_saves.ERRORS as e:
            decky.logger.warning("save backups: can't read backup %s for %s (%s: %s)", name, game_id, type(e).__name__, e)
            return {"ok": False, "error": "failed"}
        error = self.put_drive(target, tree, "restore", name)
        if error:
            return {"ok": False, "error": error}
        decky.logger.info("save backups: restored %s/%s for %s", group, name, game_id)
        return {"ok": True}

    def put_drive(self, target: dict, tree: dict, reason: str, spare: str = "") -> str:
        path = target["paths"][0]
        if not os.path.isfile(path):
            return "missing_drive"
        if not self._restoring.acquire(blocking=False):
            return "restoring"
        try:
            with xbox_saves.held(path) as (real, handle):
                xbox_saves.known(handle)
                room = xbox_saves.room(real, xbox_saves.size_of(tree))
                if room["free"] < room["needed"]:
                    return "no_space"
                if not self.back_up(target, reason, "restore", spare=spare):
                    return "failed"
                xbox_saves.put(real, handle, target["title"], tree)
        except (xbox_saves.Busy, *xbox_saves.ERRORS) as e:
            decky.logger.warning("save backups: couldn't put a save into the drive image for %s (%s: %s)",
                                 target["gameId"], type(e).__name__, e)
            return xbox_saves.error_of(e)
        finally:
            self._restoring.release()
        return ""

    def restoring(self) -> bool:
        return self._restoring.locked()

    def drive_room(self, game_id: int, groups: list):
        name = next((row["backups"][0]["id"] for row in groups if row["group"].split("-")[0] in DRIVES), None)
        meta = self._meta(self._root / str(game_id) / name) if name is not None else None
        if meta is None:
            return None
        try:
            return xbox_saves.room(meta["sources"][0]["path"])
        except OSError:
            return None

    def clear_game(self, game_id: int) -> bool:
        game_id = self.touch("save_backups", game_id)
        if game_id != 0 and not is_game_id(game_id):
            return False
        with self._lock:
            return self._remove(self._root / str(game_id))

    def port_game(self, old: int, new: int) -> str:
        source = self._root / str(old)
        with self._lock:
            if not os.path.lexists(source):
                return "none"
            if not self._inside(source):
                return "stuck"
            moved = False
            left = False
            for group in sorted(name for name in os.listdir(source) if _GROUP.fullmatch(name)):
                held = source / group
                if not self._inside(held):
                    left = True
                    continue
                for name in self._backups_in(held):
                    stamp = held / name
                    meta = self._meta(stamp) if self._inside(stamp) else None
                    if meta is None:
                        left = True
                        continue
                    _found, raw = read_store_file(stamp / META)
                    if raw["raGameId"] == old:
                        raw["raGameId"] = new
                        save_json_file(stamp / META, raw, compact=True)
                        moved = True
                    if raw["raGameId"] != new:
                        left = True
                        continue
                    self._move_stamp(held, name, self._root / str(new) / group)
                    moved = True
                for name in os.listdir(held):
                    if name.endswith(TMP_SUFFIX):
                        self._remove(held / name)
                try:
                    os.rmdir(held)
                except OSError:
                    left = True
            try:
                os.rmdir(source)
            except OSError:
                left = True
        if left:
            return "stuck"
        return "moved" if moved else "none"

    def _move_stamp(self, held: Path, name: str, folder: Path) -> None:
        ensure_dir(folder)
        if not self._inside(held) or not self._inside(folder):
            raise wii_saves.Refused("a save-backups folder is a link")
        mine = self._meta(held / name)
        target = name
        source_fd = open_dir(held, trusted=self._root)
        try:
            folder_fd = open_dir(folder, trusted=self._root)
            try:
                while _exists_at(target, folder_fd):
                    other = self._meta(folder / target)
                    if other is not None and _same(other["sources"], mine["sources"]):
                        leaving = f".{name}{TMP_SUFFIX}"
                        if self._remove(held / leaving):
                            os.rename(name, leaving, src_dir_fd=source_fd, dst_dir_fd=source_fd)
                            self._remove(held / leaving)
                        return
                    target = _next_second(target)
                os.rename(name, target, src_dir_fd=source_fd, dst_dir_fd=folder_fd)
            finally:
                os.close(folder_fd)
        finally:
            os.close(source_fd)

    def clear_all(self) -> bool:
        with self._lock:
            if not self._inside(self._root):
                decky.logger.warning("save backups: save-backups is a link, not clearing it")
                return False
            try:
                names = os.listdir(self._root)
            except FileNotFoundError:
                return True
            except OSError:
                return False
            ok = True
            for name in names:
                ok = self._remove(self._root / name) and ok
        decky.logger.info("save backups: cleared every backup")
        return ok


def _played(target: dict, reason: str) -> bool:
    player = target.get("player")
    if not player or target["core"] in (player.lower(), eden_saves.NOBODY):
        return True
    return reason in ("mid", "end") and _newest_mtime(target["paths"]) >= target["since"]


def group_name(target: dict):
    emulator = target.get("emulator")
    if emulator == "retroarch":
        core = str(target.get("core") or "").lower()
        return f"retroarch-{core}" if _CORE.fullmatch(core) else None
    if emulator == "dolphin":
        install = target.get("install") or ""
        if install not in ("", "flatpak", "appimage"):
            return None
        group = f"dolphin-{install}" if install else "dolphin"
        title = str(target.get("title") or "").lower()
        if target["gameId"] == 0 and _TITLE.fullmatch(title):
            group = f"{group}-{title}"
        return group
    if emulator == "azahar" and target.get("install") in ("flatpak", "appimage"):
        return f"azahar-{target['install']}"
    if emulator == "xemu" and target.get("install") in ("flatpak", "appimage") and _XBOX.fullmatch(str(target.get("title"))):
        return f"xemu-{target['install']}"
    user = str(target.get("core") or "")
    if emulator == "eden" and target.get("install") in ("flatpak", "appimage") and _USER.fullmatch(user):
        return f"eden-{target['install']}-{user}"
    return None


def group_label(meta: dict) -> str:
    if meta["emulator"] == "retroarch":
        return f"RetroArch · {meta['coreName'] or meta['core']}"
    name = {"azahar": "Azahar", "eden": "Eden", "xemu": "xemu"}.get(meta["emulator"], "Dolphin")
    if meta["install"]:
        return f"{name} ({'Flatpak' if meta['install'] == 'flatpak' else 'AppImage'})"
    return name


def emulator_running() -> bool:
    return wii_saves.running(RUNNING_NAMES)


def _place(meta: dict, source: dict) -> str:
    return os.path.realpath(source["path"]) if meta["emulator"] == "eden" else source["path"]


def own_running(groups) -> bool:
    kinds = {group.split("-")[0] for group in groups}
    return any(kind in kinds and emulator_service.running(kind) for kind in OWN_FOLDERS + DRIVES)


def _plain_name(name: str) -> bool:
    return bool(name) and "/" not in name and "\0" not in name and not name.startswith(".") and len(name) <= 255


def _dirs_in(folder: Path) -> list:
    return [os.path.relpath(os.path.join(top, name), folder) for top, names, _files in os.walk(folder) for name in names]


def _swap_in(source: Path, path: Path) -> None:
    real = user_file_target(path, child_owner())
    wanted, have = wii_saves.contents(source), wii_saves.contents(real)
    changed = sorted(relative for relative, digest in wanted.items() if have.get(relative) != digest)
    extra = [relative for relative in have if relative not in wanted and wii_saves.CONFLICT_MARK not in relative]
    for relative in changed:
        wii_saves.no_clash(real, relative)
    staged = real.parent / f".{real.name}{TMP_SUFFIX}"
    if os.path.lexists(staged):
        shutil.rmtree(staged)
    try:
        ensure_dir(staged, trusted=real.parent)
        for relative in changed:
            ensure_dir((staged / relative).parent, trusted=staged)
            keep = stat.S_IMODE(os.lstat(real / relative).st_mode) if relative in have else None
            with atomic_file(staged / relative, trusted=staged, keep_mode=keep) as out:
                out.write(wii_saves.read_plain(source / relative))
                out.flush()
                os.fsync(out.fileno())
        for relative in changed:
            ensure_dir((real / relative).parent, trusted=real)
        for relative in changed:
            _move(staged / relative, staged, real / relative, real)
        for relative in extra:
            try:
                _drop(os.unlink, real / relative, real)
            except FileNotFoundError:
                pass
        dirs = _dirs_in(source)
        for relative in dirs:
            ensure_dir(real / relative, trusted=real)
        for relative in sorted(set(_dirs_in(real)) - set(dirs), reverse=True):
            try:
                _drop(os.rmdir, real / relative, real)
            except OSError:
                pass
        for folder in {real, *((real / relative).parent for relative in changed)}:
            _sync_dir(folder)
    finally:
        shutil.rmtree(staged, ignore_errors=True)


def _move(source: Path, below: Path, target: Path, trusted: Path) -> None:
    from_fd = open_dir(source.parent, below)
    try:
        to_fd = open_dir(target.parent, trusted)
        try:
            os.replace(source.name, target.name, src_dir_fd=from_fd, dst_dir_fd=to_fd)
        finally:
            os.close(to_fd)
    finally:
        os.close(from_fd)


def _drop(remove, target: Path, trusted: Path) -> None:
    fd = open_dir(target.parent, trusted)
    try:
        remove(target.name, dir_fd=fd)
    finally:
        os.close(fd)


def _snapshot(paths, reads, match: str = "", with_dirs: bool = False) -> list:
    owner = child_owner()
    sources = []
    for path, read in zip(paths, reads, strict=True):
        path = Path(path)
        if not _plain_name(path.name):
            continue
        try:
            real = user_file_target(read, owner)
            st = os.stat(real)
        except FileNotFoundError:
            continue
        if stat.S_ISDIR(st.st_mode):
            if match:
                files = {entry: wii_saves.read_plain(real / entry) for entry in _gci_names(real, match)}
                files = {entry: data for entry, data in files.items() if data}
            else:
                files = {relative: wii_saves.read_plain(real / relative) for relative in sorted(wii_saves.contents(real))
                         if wii_saves.CONFLICT_MARK not in relative}
            if not any(files.values()):
                continue
            summary = "".join(f"{relative}\0{hashlib.sha1(data).hexdigest()}\n" for relative, data in files.items())
            source = {"path": str(path), "file": path.name, "kind": "files" if match else "folder", "files": files,
                      "sha256": hashlib.sha256(summary.encode("utf-8", "surrogateescape")).hexdigest()}
            if match:
                source["match"] = match
            if with_dirs:
                source["dirs"] = _dirs_in(real)
            sources.append(source)
            continue
        if not stat.S_ISREG(st.st_mode) or st.st_size == 0:
            continue
        data = wii_saves.read_plain(real)
        if not data:
            continue
        sources.append({"path": str(path), "file": path.name, "kind": "file", "data": data,
                        "sha256": hashlib.sha256(data).hexdigest()})
    return sources


def _clock_of(folder: Path, meta: dict) -> str:
    if meta["emulator"] != "retroarch" or meta["systemId"] not in CLOCK_SYSTEMS \
            or meta["core"] not in rtc_formats.SIZES:
        return ""
    for source in meta["sources"]:
        if source["kind"] == "file" and source["file"].endswith(".rtc"):
            try:
                size = os.stat(folder / source["file"]).st_size
            except OSError:
                return ""
            return next((core for core, wanted in rtc_formats.SIZES.items() if wanted == size), "")
    return ""


def _recorded(source: dict) -> dict:
    kept = {"path": source["path"], "file": source["file"], "kind": source["kind"], "sha256": source["sha256"]}
    if source.get("match"):
        kept["match"] = source["match"]
    if "marks" in source:
        kept["marks"] = source["marks"]
    return kept


def _gci_names(folder: Path, match: str) -> list:
    names = []
    for entry in sorted(os.listdir(folder)):
        if not (entry.startswith(match) and entry.endswith(".gci") and wii_saves.CONFLICT_MARK not in entry
                and _plain_name(entry)):
            continue
        if stat.S_ISREG(os.lstat(folder / entry).st_mode):
            names.append(entry)
    return names


def _exists_at(name: str, dir_fd: int) -> bool:
    try:
        os.stat(name, dir_fd=dir_fd, follow_symlinks=False)
    except FileNotFoundError:
        return False
    return True


def _next_second(name: str) -> str:
    moment = int(time.mktime(time.strptime(name[:14], "%Y%m%d%H%M%S"))) + 1
    return time.strftime("%Y%m%d%H%M%S", time.localtime(moment)) + name[14:]


def _same(kept: list, sources: list) -> bool:
    return {(source["file"], source["sha256"]) for source in kept} == \
        {(source["file"], source["sha256"]) for source in sources}


def _newest_mtime(paths) -> float:
    newest = 0.0
    for path in paths:
        try:
            st = os.stat(path)
        except OSError:
            continue
        if stat.S_ISDIR(st.st_mode):
            for top, _dirs, files in os.walk(path):
                for name in files:
                    try:
                        newest = max(newest, os.lstat(os.path.join(top, name)).st_mtime)
                    except OSError:
                        pass
        newest = max(newest, st.st_mtime)
    return newest


def _steady(paths) -> bool:
    for attempt in range(STEADY_TRIES):
        if time.time() - _newest_mtime(paths) >= STEADY_SECONDS:
            return True
        if attempt + 1 < STEADY_TRIES:
            time.sleep(STEADY_SECONDS)
    return False


def _just_written(paths, started: float) -> bool:
    return any(wii_saves.changed_since(user_file_target(path, child_owner()), started - STEADY_SECONDS)
               for path in paths)


def _write_bytes(path: Path, data: bytes) -> None:
    with atomic_file(path, tmp_name=f".{path.name}{TMP_SUFFIX}") as out:
        out.write(data)
        out.flush()
        os.fsync(out.fileno())


def _put_file(path: Path, data: bytes) -> None:
    target = user_file_target(path, child_owner())
    _write_into(target.parent, target.name, data)
    _sync_dir(target.parent)


def _put_files(folder: Path, match: str, files: dict) -> None:
    real = user_file_target(folder, child_owner())
    if not real.is_dir():
        raise wii_saves.Refused("the GCI folder isn't a folder")
    have = _gci_names(real, match)
    for entry, data in files.items():
        _write_into(real, entry, data)
    for entry in sorted(set(have) - set(files)):
        fd = open_dir(real, real)
        try:
            os.unlink(entry, dir_fd=fd)
        except FileNotFoundError:
            pass
        finally:
            os.close(fd)
    _sync_dir(real)


def _write_into(folder: Path, name: str, data: bytes) -> None:
    keep = None
    try:
        st = os.lstat(folder / name)
        if not stat.S_ISREG(st.st_mode):
            raise wii_saves.Refused(f"{name} isn't a plain file")
        keep = stat.S_IMODE(st.st_mode)
    except FileNotFoundError:
        pass
    with atomic_file(folder / name, trusted=folder, keep_mode=keep, tmp_name=f".{name}{TMP_SUFFIX}") as out:
        out.write(data)
        out.flush()
        os.fsync(out.fileno())


def _sync_dir(folder: Path) -> None:
    fd = os.open(folder, os.O_RDONLY | os.O_DIRECTORY | os.O_CLOEXEC)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def clean_game_id(value) -> int:
    game_id = to_int(value, 0)
    return game_id if is_game_id(game_id) else 0
