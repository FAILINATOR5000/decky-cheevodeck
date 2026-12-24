import asyncio
import contextlib
import hashlib
import os
import threading
import time
from functools import partial
from pathlib import Path

import decky

from multiplayer_protocol import is_ulid
from services.save_backups import ROOT as BACKUPS_ROOT, emulator_running
from utils import (
    durable_writes, game_id_from_key, is_non_ra_game, is_ra_game, is_real_dir, norm_game_id, read_store_file,
    save_json_file, to_int,
)


SCHEMA_VERSION = 1
RETRY_SECONDS = 600
BUSY_POLL_SECONDS = 2
STEP_WAIT_SECONDS = 5
PUBLISH_WAIT_SECONDS = 2
RUNNING_PAUSE_SECONDS = 0.05

OWN_TREES = {
    "game_options": "multiplayer_game_options",
    "dolphin_mappings": "dolphin_game_mappings",
    "backup_settings": "save_backup_settings",
}
PER_GAME = ("notes", "guides", "memories", "game_options", "dolphin_mappings", "backup_settings")
LISTS = ("collections", "recent", "volumes")
ROOM_BUSY = ("game_options", "volumes", "play_picks")
STAMP_SIZES = {"raData": 3, "ids": 2, "aliases": 3, "demotions": 3}
DONE, FAILED, BUSY = range(3)
MEDIA_HOST = "https://media.retroachievements.org"
CARDS = {
    "card": ("New Achievements for Your Games", "Files that now have achievements", "promotion"),
    "demotedCard": ("Games No Longer Supported", "Files that no longer have achievements", "demotion"),
}
PAYLOAD_IMAGES = (("icon", "imageIcon"), ("ingame", "imageIngame"), ("boxart", "imageBoxArt"))


class _Forgotten(Exception):
    pass


def _names(folder: Path) -> list:
    try:
        return os.listdir(folder)
    except (FileNotFoundError, NotADirectoryError):
        return []


def _stamp_of(path: Path, sized: bool):
    try:
        found = os.stat(path)
    except FileNotFoundError:
        return None
    if sized:
        return [found.st_mtime_ns, found.st_size, found.st_ino]
    return [found.st_mtime_ns, found.st_ino]


def _clean_stamp(value, size: int):
    if value is None:
        return None
    if not isinstance(value, list) or len(value) != size:
        raise ValueError()
    if not all(type(part) is int for part in value):
        raise ValueError()
    return value


def _clean_done(done):
    if not isinstance(done, dict):
        return None
    try:
        return {key: _clean_stamp(done.get(key), size) for key, size in STAMP_SIZES.items()}
    except ValueError:
        return None


def _ra_path(value) -> str:
    if not isinstance(value, str):
        return ""
    if value.startswith(MEDIA_HOST + "/"):
        return value[len(MEDIA_HOST):]
    return value if value.startswith("/") else ""


def _identity(consoles: dict, game_id: int, icon_url) -> tuple:
    key = str(game_id)
    for console_key in sorted(consoles):
        console = consoles[console_key]
        if not isinstance(console, dict) or not isinstance(console.get("games"), dict):
            continue
        game = console["games"].get(key)
        if not isinstance(game, dict):
            continue
        return (
            str(game.get("title") or ""),
            str(console.get("name") or ""),
            icon_url(game.get("imageIcon")) or "",
            to_int(game.get("achievements"), 0),
        )
    return ("", "", "", 0)


class PromotionService:
    def __init__(self, *, runtime_dir: Path, non_ra_dir: Path, non_ra_index, cheevo_check_store, cheevo_check_service,
                 notes_store, guides_store, memories_store, collections_store, recent_store, volumes_store,
                 multiplayer_service, dolphin_game_mappings_store, backup_settings_store, save_backups,
                 cache_store, icon_service, memories_busy, settings_store, post_card, tracked_sets_store,
                 friends_service, emit, on_done=None):
        self._runtime_dir = Path(runtime_dir)
        self._non_ra_dir = Path(non_ra_dir)
        self._index = non_ra_index
        self._cheevo_check_store = cheevo_check_store
        self._cheevo_check_service = cheevo_check_service
        self._notes = notes_store
        self._guides = guides_store
        self._memories = memories_store
        self._collections = collections_store
        self._recent = recent_store
        self._volumes = volumes_store
        self._multiplayer = multiplayer_service
        self._dolphin = dolphin_game_mappings_store
        self._backup_settings = backup_settings_store
        self._save_backups = save_backups
        self._cache = cache_store
        self._icon_service = icon_service
        self._memories_busy = memories_busy
        self._settings_store = settings_store
        self._post_card = post_card
        self._tracked_sets = tracked_sets_store
        self._friends = friends_service
        self._emit = emit
        self._on_done = on_done

        self._event = threading.Event()
        self._published = threading.Event()
        self._start_lock = threading.Lock()
        self._thread = None
        self._retry = False
        self._read_only = False

        self._steps = threading.Condition()
        self._generation = 0
        self._in_flight = 0
        self._paused = 0

        self._draining = False
        self._moves = {}
        self._sources = {}
        self._identities = {}
        self._finished = set()

    def _ids_dir(self) -> Path:
        return self._non_ra_dir / "ids"

    def _aliases_path(self) -> Path:
        return self._non_ra_dir / "game_aliases.json"

    def _record_path(self) -> Path:
        return self._non_ra_dir / "promotion.json"

    def _demotions_path(self) -> Path:
        return self._non_ra_dir / "demotions.json"

    def _stamps(self) -> dict:
        ra_stamp = self._cheevo_check_store.ra_data_stamp()
        return {
            "raData": list(ra_stamp) if ra_stamp is not None else None,
            "ids": _stamp_of(self._ids_dir(), False),
            "aliases": _stamp_of(self._aliases_path(), True),
            "demotions": _stamp_of(self._demotions_path(), True),
        }

    def _read_record(self):
        found, raw = read_store_file(self._record_path())
        if found == "newer":
            if not self._read_only:
                self._read_only = True
                decky.logger.warning(
                    "non-ra: %s was written by a newer CheevoDeck; leaving the index alone", self._record_path(),
                )
            return None
        if found != "ok":
            return {"done": None, **dict.fromkeys(CARDS)}
        cards = {}
        for key in CARDS:
            card = raw.get(key)
            cards[key] = card if isinstance(card, dict) and isinstance(card.get("meta"), dict) else None
        return {"done": _clean_done(raw.get("done")), **cards}

    def _write_record(self, generation: int, record: dict) -> None:
        payload = {"schemaVersion": SCHEMA_VERSION, **record}
        self.file_step(generation, lambda: save_json_file(self._record_path(), payload, compact=True))

    def _due(self, record: dict, stamps: dict) -> bool:
        return record["done"] != stamps or any(record[key] is not None for key in CARDS)

    def start_if_due(self) -> bool:
        if not self._ids_dir().exists() and not self._aliases_path().exists():
            return False
        self._index.load_demoted()
        record = self._read_record()
        if record is None:
            return False
        if not self._due(record, self._stamps()):
            return False
        self.request()
        return True

    def on_table_saved(self) -> None:
        if not self._ids_dir().exists() and not self._aliases_path().exists():
            return
        self.request()

    def request(self) -> None:
        self._event.set()
        with self._start_lock:
            if self._thread is None or not self._thread.is_alive():
                self._thread = threading.Thread(target=self._run, name="non-ra-promote", daemon=True)
                self._thread.start()

    def _run(self) -> None:
        while True:
            if self._retry:
                self._event.wait(RETRY_SECONDS)
            else:
                self._event.wait()
            generation = self._generation
            while self._cheevo_check_service.status()["running"] and generation == self._generation:
                time.sleep(BUSY_POLL_SECONDS)
            self._event.clear()
            if generation != self._generation:
                continue
            try:
                self._retry = self._pass(generation)
            except _Forgotten:
                self._retry = False
            except Exception as exc:
                self._retry = False
                decky.logger.warning("promote: the pass failed: %s", type(exc).__name__)
            finally:
                self._published.set()

    def promote_now(self) -> None:
        self._published.clear()
        self.request()
        self._published.wait(PUBLISH_WAIT_SECONDS)

    def file_step(self, generation: int, step):
        with self._steps:
            while self._paused and generation == self._generation:
                self._steps.wait()
            if generation != self._generation:
                raise _Forgotten()
            self._in_flight += 1
        try:
            with durable_writes():
                return step()
        finally:
            with self._steps:
                self._in_flight -= 1
                self._steps.notify_all()

    def forget(self) -> None:
        with self._steps:
            self._generation += 1
            self._draining = False
            self._sources = {}
            self._moves = {}
            self._finished = set()
            self._read_only = False
            self._steps.notify_all()
            self._wait_for_steps()

    def _wait_for_steps(self) -> None:
        deadline = time.monotonic() + STEP_WAIT_SECONDS
        while self._in_flight:
            left = deadline - time.monotonic()
            if left <= 0:
                break
            self._steps.wait(left)

    @contextlib.contextmanager
    def paused(self):
        with self._steps:
            self._paused += 1
            self._wait_for_steps()
        try:
            yield
        finally:
            with self._steps:
                self._paused -= 1
                self._steps.notify_all()

    def _pass(self, generation: int) -> bool:
        if self._read_only:
            return False
        stamps = self._stamps()
        record = self._read_record()
        if record is None:
            return False
        if (stamps["ids"] is None and stamps["aliases"] is None) or not self._due(record, stamps):
            return False
        if any(record[key] is not None for key in CARDS):
            self._recover_cards(generation, record)

        consoles = (self._cheevo_check_store.load_ra_data() or {}).get("consoles") or {}
        plan = self._index.plan_aliases(consoles)
        if plan is None:
            return False
        if plan == "read-only":
            record["done"] = self._stamps_after(stamps)
            self._write_record(generation, record)
            return False
        demotion = self._index.plan_demotions(
            consoles, self._cheevo_check_store.read_picked(), self._cheevo_check_store.hash_cache_view(),
        )
        if demotion is not None:
            for game_id, row in demotion["demote"].items():
                row["images"] = self._images(game_id, row["images"])
            plan = {**plan, **{key: demotion[key] for key in ("demote", "back", "delete", "drop")}}
        targets = {row["to"] for row in plan["added"].values()} | {row["to"] for row in plan["moved"].values()}
        targets.update(target for target in self._index.move_map().values() if is_ra_game(target))
        targets.update(plan.get("back", ()))
        targets.update(plan.get("delete", ()))
        targets.update(game_id for game_id, row in self._index.demoted_rows().items() if row.get("back"))
        identities = {target: _identity(consoles, target, self._icon_service.game_icon_url) for target in targets}
        planned = {
            "card": self._plan_card(plan["added"], identities),
            "demotedCard": self._plan_demoted_card(demotion, consoles) if demotion is not None else None,
        }
        if any(planned.values()):
            record.update({key: {"meta": meta} if meta else None for key, meta in planned.items()})
            self._write_record(generation, record)
        written = self.file_step(generation, lambda: self._index.write_aliases(plan))
        consoles = None
        if not written:
            return False
        stamps = self._stamps_after(stamps)
        settled = True
        if demotion is not None:
            settled = self._settle_demotions(generation, stamps, demotion["prune"], demotion["told"])

        moves = self._index.move_map()
        if self._index.has_demotions:
            import non_ra_promotion
            moves = non_ra_promotion.bring_back(moves, self._index.demoted_rows())
        sources = {}
        for old in sorted(moves):
            sources.setdefault(moves[old], []).append(old)
        with self._steps:
            if generation != self._generation:
                raise _Forgotten()
            self._moves = moves
            self._sources = sources
            self._identities = identities
            self._finished = set()
            self._draining = bool(moves)
        self._published.set()

        left = self._set_aside(generation, demotion["picks"] if demotion is not None else [])
        if moves:
            left = max(left, self._port(generation, moves))
        if any(record[key] is not None for key in CARDS):
            for key in CARDS:
                if record[key] is not None:
                    self._send_card(generation, key, record[key]["meta"])
                    record[key] = None
            self._write_record(generation, record)
        if left or not settled:
            return left == BUSY
        back = sorted(game_id for game_id, row in self._index.demoted_rows().items() if row.get("back"))
        if back:
            plan = {"added": {}, "moved": {}, "delete": back}
            if not self.file_step(generation, lambda: self._index.write_aliases(plan)):
                return False
            stamps = self._stamps_after(stamps)
        record["done"] = stamps
        self._write_record(generation, record)
        self._draining = False
        self._sources = {}
        self._moves = {}
        self._finished = set()
        if self._on_done is not None:
            self._on_done()
        return False

    def _cards_on(self) -> bool:
        return self._settings_store.get_notify_promotion_enabled(self._settings_store.load_config())

    def _plan_card(self, added: dict, identities: dict):
        if not self._cards_on():
            return None
        games = {}
        for game_id in sorted(added):
            target = added[game_id]["to"]
            title, _console, _icon, achievements = identities.get(target, ("", "", "", 0))
            if achievements <= 0:
                continue
            row = games.setdefault(target, {"gameId": target, "ids": [], "title": title, "files": []})
            row["ids"].append(game_id)
            row["files"] = sorted(set(row["files"]) | set(self._files_of(game_id, target)))
        if not games:
            return None
        rows = sorted(games.values(), key=lambda row: (row["title"].casefold(), row["gameId"]))
        promoted = ",".join(f"{game_id}@{added[game_id]['at']}" for game_id in sorted(added))
        digest = hashlib.sha1(promoted.encode()).hexdigest()
        return {"pass": digest[:16], "games": rows, "files": sum(len(row["files"]) for row in rows)}

    def _files_of(self, game_id: int, target: int) -> list:
        files = self._index.files_of(game_id)
        if files:
            return files
        hashes = self._index.hashes_of(game_id)
        found = set()
        for row in (self._cheevo_check_store.load_results() or {}).get("supportedGames", ()):
            if not isinstance(row, dict) or row.get("gameId") != target:
                continue
            known = {item.get("path"): item.get("raHash") for item in row.get("files") or ()}
            for path in row.get("paths") or ():
                digest = known.get(path) or self._cheevo_check_service.cached_room_hash(path, row.get("systemId"))
                if not digest or digest in hashes:
                    found.add(os.path.basename(path))
        return sorted(found)

    def _plan_demoted_card(self, demotion: dict, consoles: dict):
        if not (demotion["demote"] or demotion["unlinked"]) or not self._cards_on():
            return None
        rows = []
        named = []
        for game_id, row in demotion["unlinked"].items():
            title, _console, _icon, achievements = _identity(consoles, game_id, self._icon_service.game_icon_url)
            if title and achievements <= 0:
                continue
            named += [f"{key}@{at}" for key, at in row["links"].items()]
            rows.append({
                "gameId": game_id, "ids": [], "links": list(row["links"]), "title": row["title"], "files": row["files"],
            })
        for game_id, row in demotion["demote"].items():
            title, _console, _icon, achievements = _identity(consoles, game_id, self._icon_service.game_icon_url)
            if title and achievements <= 0:
                continue
            files = set()
            for lost in demotion["lost"][game_id]:
                files.update(self._index.files_of(lost))
            named.append(f"{game_id}@{row['at']}")
            rows.append({"gameId": game_id, "ids": [game_id], "title": row["title"], "files": sorted(files)})
        if not rows:
            return None
        rows.sort(key=lambda row: (row["title"].casefold(), row["gameId"]))
        digest = hashlib.sha1(",".join(sorted(named)).encode()).hexdigest()
        return {"pass": digest[:16], "games": rows, "files": sum(len(row["files"]) for row in rows)}

    def _recover_cards(self, generation: int, record: dict) -> None:
        found, raw = read_store_file(self._aliases_path())
        state = self._index.demotion_state()
        told = {link for link, row in state["unlinked"].items() if row.get("told")} if state is not None else set()
        for key, table in (("card", "aliases"), ("demotedCard", "demoted")):
            if record[key] is None:
                continue
            written = set()
            if found == "ok" and isinstance(raw.get(table), dict):
                written = {game_id_from_key(name) for name in raw[table]}
            meta = record[key]["meta"]
            games = meta.get("games")
            rows = [
                row for row in (games if isinstance(games, list) else [])
                if isinstance(row, dict) and isinstance(row.get("ids"), list)
                and (any(type(game_id) is int and game_id in written for game_id in row["ids"])
                     or told.intersection(row.get("links") or ()))
            ]
            if rows:
                self._send_card(generation, key, {**meta, "games": rows})
            record[key] = None
        self._write_record(generation, record)

    def _send_card(self, generation: int, key: str, meta: dict) -> None:
        title, body, view = CARDS[key]
        card = {
            "type": "system",
            "kind": "actionable",
            "iconSource": "none",
            "title": title,
            "body": body,
            "source": "notifications",
            "target": {"view": view},
            "meta": meta,
        }
        self.file_step(generation, lambda: self._post_card(card))

    def _stamps_after(self, stamps: dict) -> dict:
        return {**stamps, "aliases": _stamp_of(self._aliases_path(), True)}

    def _settle_demotions(self, generation: int, stamps: dict, prune: list, told: list) -> bool:
        demoted = {game_id for game_id in self._index.demoted_rows() if self._index.is_demoted(game_id)}
        stamp = partial(_stamp_of, self._demotions_path(), True)
        settled, before, after = self.file_step(
            generation, lambda: self._index.settle_demotions(prune, demoted, stamp, told),
        )
        if before == stamps["demotions"]:
            stamps["demotions"] = after
        return settled

    def _images(self, game_id: int, images: dict) -> dict:
        found = dict(images)
        payloads = []
        cached = self._cache.load_payload().get("payload")
        if isinstance(cached, dict) and cached.get("gameId") == game_id:
            payloads.append(cached)
        for record in self._settings_store.normalize_user_records(self._settings_store.load_config()):
            name = str(record.get("username") or "")
            if name:
                payloads.append(self._friends.cached_game_payload(name, game_id))
        for payload in payloads:
            if not isinstance(payload, dict):
                continue
            for name, key in PAYLOAD_IMAGES:
                if not found[name]:
                    found[name] = _ra_path(payload.get(key))
        return found

    def _set_aside(self, generation: int, picks: list) -> int:
        demoted = {game_id: row for game_id, row in self._index.demoted_rows().items() if not row.get("back")}
        left = DONE
        logged = set()
        stores = (
            ("tracked", self._settings_store.set_aside_tracked, self._settings_store.put_back_tracked),
            ("tracked_sets", self._tracked_sets.set_aside_game, self._tracked_sets.put_back_game),
        )
        active = str(self._settings_store.load_config().get("activeUlid") or "")
        for ulid in self._accounts() + [""]:
            base = self._account_base("tracked", ulid)
            if base is None:
                continue
            for store, set_aside, put_back in stores:
                try:
                    held = self._held_aside(base / "set_aside" / store)
                except OSError as exc:
                    decky.logger.warning("promote: moving %s failed: %s", store, type(exc).__name__)
                    left = max(left, FAILED)
                    held = []
                moved = self._tracked_moved if store == "tracked" and ulid == active else None
                steps = [(game_id, put_back) for game_id in held if game_id not in demoted]
                steps += [(game_id, set_aside) for game_id in sorted(demoted)]
                for game_id, step in steps:
                    left = max(left, self._call(
                        generation, store, game_id, partial(step, base, game_id), logged, False, moved,
                    ))
        for game_id, digest in picks + [(game_id, demoted[game_id]["hash"]) for game_id in sorted(demoted)]:
            step = partial(self._cheevo_check_store.forget_picked_hash, game_id, digest)
            left = max(left, self._call(generation, "picked", game_id, step, logged, True))
        return left

    def _held_aside(self, folder: Path) -> list:
        found = []
        for name in _names(folder):
            game_id = game_id_from_key(name[:-5]) if name.endswith(".json") else None
            if is_ra_game(game_id):
                found.append((os.stat(folder / name).st_mtime_ns, game_id))
        return [game_id for _at, game_id in sorted(found, reverse=True)]

    def _tracked_moved(self, game_id: int) -> None:
        self._emit("cheevodeck_data_imported", {"kind": "tracked", "gameId": game_id})

    def _accounts(self) -> list:
        names = set()
        for folder in (self._runtime_dir, *(self._runtime_dir / tree for tree in OWN_TREES.values())):
            names.update(name for name in _names(folder) if is_ulid(name))
        return sorted(names)

    def _account_base(self, store: str, ulid: str):
        if store in OWN_TREES:
            if not ulid:
                return None
            base = self._runtime_dir / OWN_TREES[store] / ulid
        else:
            base = self._runtime_dir / ulid if ulid else self._runtime_dir
        return base if is_real_dir(base) else None

    def _in_use(self):
        try:
            return self._multiplayer.games_in_use()
        except RuntimeError:
            return None

    def _busy(self, store: str, old: int, new: int, in_use, running_emulator: bool) -> bool:
        if store == "memories":
            return self._memories_busy()
        if store == "save_backups":
            if in_use is None:
                return True
            return running_emulator or old in in_use["follows"] or new in in_use["follows"]
        if store in ROOM_BUSY:
            if in_use is None:
                return True
            return old in in_use["rooms"] or new in in_use["rooms"]
        return False

    def _game_running(self, in_use, running_emulator: bool) -> bool:
        if in_use is None:
            return True
        return bool(in_use["play"] or in_use["rooms"] or in_use["follows"]) or running_emulator

    def _found(self, store: str, base: Path) -> set:
        found = set()
        if store == "notes":
            found.update(game_id_from_key(name[:-5]) for name in _names(base / "notes") if name.endswith(".json"))
        elif store == "guides":
            folder = base / "guides"
            found.update(
                game_id_from_key(name[:-len("_guides.json")])
                for name in _names(folder) if name.endswith("_guides.json")
            )
            found.update(game_id_from_key(name.split("_", 1)[0]) for name in _names(folder / "cache") if "_" in name)
        elif store == "memories":
            folder = base / "memories"
            found.update(game_id_from_key(name[:-5]) for name in _names(folder) if name.endswith(".json"))
            found.update(game_id_from_key(name) for name in _names(base / "memory_thumbs"))
            found.update(self._memories_mentions(folder))
        elif store == "save_backups":
            found.update(game_id_from_key(name) for name in _names(base / BACKUPS_ROOT))
        else:
            found.update(game_id_from_key(name[:-5]) for name in _names(base) if name.endswith(".json"))
        found.discard(None)
        return found

    def _memories_mentions(self, folder: Path) -> set:
        mentions = []
        _found, prefs = read_store_file(folder / "_index.json")
        if isinstance(prefs, dict):
            mentions += [prefs.get(key) for key in ("lastGameId", "seededForGameId")]
        found, raw = read_store_file(folder / "_games.json")
        if found == "ok" and isinstance(raw.get("games"), list):
            mentions += [row.get("gameId") for row in raw["games"] if isinstance(row, dict)]
        return {game_id for game_id in map(norm_game_id, mentions) if game_id is not None}

    def _port_one(self, store: str, ulid: str, base: Path, old: int, new: int) -> str:
        if store == "notes":
            return self._notes.port_game(base / "notes", old, new)
        if store == "guides":
            return self._guides.port_game(base / "guides", old, new)
        if store == "memories":
            identity = self._identities.get(new) if is_ra_game(new) else None
            if is_ra_game(new) and identity is None:
                identity = ("", "", "", 0)
            return self._memories.port_game(base / "memories", base / "memory_thumbs", old, new, identity)
        if store == "game_options":
            return self._multiplayer.port_game_options(ulid, old, new)
        if store == "dolphin_mappings":
            return self._dolphin.port_game(ulid, old, new)
        if store == "backup_settings":
            return self._backup_settings.port_game(ulid, old, new)
        return self._save_backups.port_game(old, new)

    def _port_list(self, store: str, base, mapping: dict) -> str:
        if store == "collections":
            identities = {target: self._identities.get(target, ("", "", "", 0))
                          for target in mapping.values() if is_ra_game(target)}
            return self._collections.port_ids(base, mapping, identities)
        if store == "recent":
            return self._recent.port_ids(base, mapping)
        if store == "volumes":
            return self._volumes.port_ids(base, mapping)
        return self._multiplayer.port_play_picks(mapping)

    def _call(self, generation: int, store: str, where, step, logged: set, quiet: bool, moved=None) -> int:
        try:
            result = self.file_step(generation, step)
        except _Forgotten:
            raise
        except Exception as exc:
            decky.logger.warning("promote: moving %s failed: %s", store, type(exc).__name__)
            return FAILED
        if result == "stuck" and not quiet and (store, where) not in logged:
            logged.add((store, where))
            decky.logger.warning("promote: left %s for %s alone", store, where)
        if result == "ok" and moved is not None:
            moved(where)
        return DONE

    def _settle(self, running: bool) -> None:
        time.sleep(RUNNING_PAUSE_SECONDS if running else 0)

    def _port_games(self, generation: int, store: str, ulid: str, base, pairs: list, logged: set,
                    quiet: bool) -> int:
        if not pairs:
            return DONE
        in_use = self._in_use()
        running_emulator = emulator_running()
        running = self._game_running(in_use, running_emulator)
        left = DONE
        for old, new in pairs:
            if self._busy(store, old, new, in_use, running_emulator):
                left = BUSY
                continue
            left = max(left, self._call(
                generation, store, old,
                lambda old=old, new=new: self._port_one(store, ulid, base, old, new),
                logged, quiet,
            ))
            self._settle(running)
        return left

    def _port_lists(self, generation: int, store: str, where: str, base, mapping: dict, logged: set,
                    quiet: bool) -> int:
        if not mapping:
            return DONE
        in_use = self._in_use()
        running_emulator = emulator_running()
        left = DONE
        if store in ROOM_BUSY:
            kept = {old: new for old, new in mapping.items()
                    if not self._busy(store, old, new, in_use, running_emulator)}
            if len(kept) != len(mapping):
                left = BUSY
            mapping = kept
            if not mapping:
                return left
        moved = self._call(generation, store, where, lambda: self._port_list(store, base, mapping), logged, quiet)
        self._settle(self._game_running(in_use, running_emulator))
        return max(left, moved)

    def _port_store(self, generation: int, store: str, moves: dict, logged: set, quiet: bool) -> int:
        if store == "play_picks":
            return self._port_lists(generation, store, "every account", None, moves, logged, quiet)
        if store == "save_backups":
            return self._port_account(generation, store, "", moves, logged, quiet)
        left = DONE
        for ulid in self._accounts() + [""]:
            left = max(left, self._port_account(generation, store, ulid, moves, logged, quiet))
        return left

    def _port_account(self, generation: int, store: str, ulid: str, moves: dict, logged: set, quiet: bool) -> int:
        base = self._account_base(store, ulid)
        if base is None:
            return DONE
        if store in LISTS:
            return self._port_lists(generation, store, ulid or "the signed-out scope", base, moves, logged, quiet)
        try:
            found = self._found(store, base)
        except OSError as exc:
            decky.logger.warning("promote: moving %s failed: %s", store, type(exc).__name__)
            return FAILED
        pairs = [(old, moves[old]) for old in sorted(found) if old in moves]
        return self._port_games(generation, store, ulid, base, pairs, logged, quiet)

    def _port(self, generation: int, moves: dict) -> int:
        logged = set()
        left = self._port_store(generation, "play_picks", moves, logged, False)
        for ulid in self._accounts() + [""]:
            for store in PER_GAME + LISTS:
                left = max(left, self._port_account(generation, store, ulid, moves, logged, False))
        left = max(left, self._port_store(generation, "save_backups", moves, logged, False))
        for old in sorted(moves):
            if is_non_ra_game(old):
                left = max(left, self._call(
                    generation, "icons", old, partial(self._cache.drop_game_bundle, old), logged, True,
                ))
        return left

    def busy_with(self, game_id) -> bool:
        return self._draining or is_non_ra_game(game_id) or self._index.has_demotions

    def touch(self, store: str, game_id=None):
        if not self.busy_with(game_id):
            return game_id
        if game_id is not None and type(game_id) is not int:
            return game_id
        try:
            asyncio.get_running_loop()
        except RuntimeError:
            pass
        else:
            target = self._index.resolve_built(game_id) if game_id is not None else None
            if self._pending(store, target):
                self.request()
            return target
        target = self._index.resolve(game_id) if game_id is not None else None
        if self._pending(store, target):
            try:
                self._touch_port(store, target)
            except (_Forgotten, OSError):
                pass
        return target

    def _pending(self, store: str, target) -> bool:
        if not self._draining or (store, target) in self._finished:
            return False
        if target is None:
            return store in ("collections", "recent") and bool(self._moves)
        return target in self._sources

    def _touch_port(self, store: str, target) -> None:
        generation = self._generation
        finished = self._finished
        if target is None:
            mapping = dict(self._moves)
        else:
            mapping = {old: target for old in self._sources.get(target, [])}
        if not mapping:
            return
        if self._port_store(generation, store, mapping, set(), True) == DONE and finished is self._finished:
            finished.add((store, target))
