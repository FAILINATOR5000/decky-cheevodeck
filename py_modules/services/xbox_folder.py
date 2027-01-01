import json
import os
import re
import stat
import threading
import time
from contextlib import contextmanager
from pathlib import Path

import decky
from services import wii_saves, xbox_saves
from services.save_backups import _drop, _move, _sync_dir
from utils import (
    atomic_file,
    child_owner,
    durable_writes,
    ensure_dir,
    exclusive_file,
    is_newer_schema,
    load_json_file,
    save_json_file,
    to_int,
    user_file_target,
)
from xbox_drive import NAME_MAX, SAVE_MAX

HOME = "game-saves"
SYSTEM = "xbox"
RECORDS = "xbox_save_folder"
MOVES = "moves.json"
NOTE = "cheevodeck.json"
NOTE_MAX = 4 << 20
MARKER = ".cheevodeck-saves"
SCHEMA_VERSION = 1
BEFORE_MAX = 100
LOCK_WAIT_SECONDS = 10
TEMP = ".syncthing.cheevodeck-"
ARRIVING = (".syncthing.", "~syncthing~")
LEFT_BY_PCS = ("desktop.ini", "thumbs.db")
ERRORS = (OSError, ValueError, *xbox_saves.ERRORS)

ASKED = {
    "both": ("folder", "mine"),
    "mixed": ("folder", "mine"),
    "planted": ("folder", "mine"),
    "coming": ("skip",),
    "unusable": ("skip",),
    "newer": ("skip",),
}
TITLE = re.compile(r"[0-9a-f]{8}")
LINES = {
    "missing": "The save folder isn't there. {{game}} uses the save on this device.",
    "write": "Couldn't copy {{game}}'s save to the save folder.",
    "clash": "{{game}} was also played on another device. CheevoDeck asks which save to keep the next time you launch it.",
    "copy": "Couldn't copy all of your Xbox saves to the new folder. They're still in the old one, and this device's save for each game goes to the new folder the next time you launch it.",
}


class XboxFolder:

    def __init__(self, *, runtime_dir, settings_store, game_settings, backups, title_of, notify):
        self._home = Path(runtime_dir) / HOME / SYSTEM
        self._records = Path(runtime_dir) / RECORDS
        self._settings_store = settings_store
        self._game_settings = game_settings
        self._backups = backups
        self._title_of = title_of
        self._notify = notify
        self._locks = {}
        self._locks_guard = threading.Lock()
        self._moves = None
        self._moves_lock = threading.Lock()
        self._mover = None

    def takes(self, target) -> bool:
        return target is not None and target["emulator"] == "xemu" and bool(self._game_settings.get(target["gameId"])["folder"])

    def root(self):
        chosen = self._chosen()
        try:
            if not chosen:
                ensure_dir(self._home)
            real = user_file_target(chosen or self._home, child_owner())
            if not self._is_there(real):
                return None
        except OSError:
            return None
        return real

    def _is_there(self, real: Path) -> bool:
        return real.is_dir() and (real == Path(os.path.realpath(self._home)) or (real / MARKER).is_file())

    def _chosen(self) -> str:
        return self._settings_store.get_xbox_saves_path(self._settings_store.load_config())

    def place(self) -> str:
        return self._chosen() or str(self._home)

    def info(self, target: dict) -> dict:
        return {"path": self.place(), "there": True,
                "on": bool(self._game_settings.get(target["gameId"])["folder"])}

    def choose(self, path: str, there: bool = True) -> dict:
        was, old = self.place(), self.root() if there else None
        if path:
            try:
                real = user_file_target(path, child_owner())
                usual = Path(os.path.realpath(self._home))
                if real != usual:
                    with atomic_file(real / MARKER, trusted=real) as out:
                        out.write(b"CheevoDeck keeps Xbox saves here.\n")
            except OSError as e:
                decky.logger.warning("save folder: can't write there (%s)", type(e).__name__)
                return {"ok": False, "error": "cant_write"}
            path = "" if real == usual else str(real)
        self._settings_store.update_xbox_saves_path(path)
        new = self.root()
        if new is not None and new != old and self.place() != was:
            if old is None:
                self._notify(LINES["copy"], {})
            else:
                with self._moves_lock:
                    self._save_moves([*self._left_moves(), [str(old), str(new)]])
            self._move_on()
        return {"ok": True}

    def _left_moves(self) -> list:
        if self._moves is None:
            raw = load_json_file(self._records / MOVES, {})
            rows = raw.get("moves") if isinstance(raw, dict) and not is_newer_schema(raw, SCHEMA_VERSION) else None
            self._moves = [row for row in rows if isinstance(row, list) and len(row) == 2
                           and all(isinstance(each, str) and os.path.isabs(each) for each in row)] \
                if isinstance(rows, list) else []
        return self._moves

    def _save_moves(self, moves: list) -> None:
        self._moves = moves
        try:
            ensure_dir(self._records)
            save_json_file(self._records / MOVES, {"schemaVersion": SCHEMA_VERSION, "moves": moves}, compact=True)
        except OSError as e:
            decky.logger.warning("save folder: couldn't note the change (%s)", type(e).__name__)

    def _move_on(self) -> None:
        with self._moves_lock:
            if self._left_moves() and (self._mover is None or not self._mover.is_alive()):
                self._mover = threading.Thread(target=self._copy_all, name="save-folder-copy", daemon=True)
                self._mover.start()

    def _copy_all(self) -> None:
        while True:
            with self._moves_lock:
                if not self._left_moves():
                    self._mover = None
                    return
                old, new = self._moves[0]
            failed = False
            try:
                if not self._is_there(Path(old)) or not self._is_there(Path(new)):
                    raise FileNotFoundError("one of the folders isn't there")
                titles = sorted(name for name in os.listdir(old) if TITLE.fullmatch(name))
            except OSError:
                titles, failed = [], True
            for title in titles:
                failed = not self._copy_game(Path(old), Path(new), title) or failed
            with self._moves_lock:
                self._save_moves(self._moves[1:])
            if failed:
                self._notify(LINES["copy"], {})

    def _copy_game(self, old: Path, new: Path, title: str) -> bool:
        try:
            found = read_folder(old / title)
            if not self._is_there(old):
                raise FileNotFoundError("the old folder isn't there anymore")
            if not _whole(found):
                raise wii_saves.Refused("its files can't be copied as they are")
            if not found["files"]:
                return True
            note = json.loads(wii_saves.read_plain(old / title / NOTE)) if found["note"] is not None else None
            with self._held(new / title, -1):
                there = read_folder(new / title)
                if not self._is_there(new):
                    raise FileNotFoundError("the new folder isn't there anymore")
                if not _gives_way(there, found):
                    return True
                write_folder(new / title, new, found["tree"], there, note, unchanged=True)
                if read_folder(new / title)["files"] != found["files"]:
                    raise wii_saves.Refused("the copy reads back different")
        except ERRORS as e:
            decky.logger.warning("save folder: couldn't copy %s to the new folder (%s: %s)", title, type(e).__name__, e)
            return False
        return True

    def _fetch(self, root: Path, title: str) -> None:
        with self._moves_lock:
            moves = list(self._left_moves())
        if not moves:
            return
        self._move_on()
        olds, at = [], str(root)
        for old, new in reversed(moves):
            if new == at:
                olds.append(old)
                at = old
        olds = [Path(old) for old in dict.fromkeys(olds) if old != str(root)]
        turn = threading.Thread(target=lambda: [self._copy_game(old, root, title) for old in olds], name="save-folder-fetch",
                                daemon=True)
        turn.start()
        turn.join(LOCK_WAIT_SECONDS)

    def check(self, target: dict, answer: str = "", key: str = "") -> dict:
        if not self.takes(target):
            return {"ok": True}
        root = self.root()
        if root is None:
            self.say_gone(target)
            return {"ok": True}
        try:
            self._fetch(root, target["title"])
            with self._held(root / target["title"]):
                return self._settle(root, target, answer, key)
        except ERRORS as e:
            decky.logger.warning("save folder: %s launches with its own save (%s: %s)", target["title"],
                                 type(e).__name__, e)
            self._say("write", target)
            return {"ok": True}

    @contextmanager
    def _held(self, folder: Path, wait: float = 0):
        with self._locks_guard:
            lock = self._locks.setdefault(str(folder), threading.Lock())
        if not lock.acquire(timeout=wait or LOCK_WAIT_SECONDS):
            raise TimeoutError("another copy is still going on in it")
        try:
            yield
        finally:
            lock.release()

    def _settle(self, root: Path, target: dict, answer: str, key: str) -> dict:
        found = self._found(root, target)
        if found is None:
            return {"ok": True}
        mine, theirs, record = found
        word = decide(mine, theirs, record)
        now = xbox_saves.checksum({"word": word, "mine": mine["save"], "theirs": theirs["save"]})
        if key != now:
            answer = ""
        if answer == "skip":
            return {"ok": True}
        if word in ASKED:
            answers = [each for each in ASKED[word] if each != "folder" or theirs["save"]]
            answers = [each if each != "mine" or mine["save"] else "skip" for each in answers]
            if answer not in answers:
                return {"ok": True, "ask": word, "answers": answers, "key": now, "game": self._title_of(target["gameId"]),
                        "path": str(root / target["title"]),
                        "folderAt": theirs["at"], "mineAt": record["at"] if record["mine"] == mine["save"] else 0,
                        "kept": self._backups.restore_backs_up(target["gameId"], target["systemId"])}
        error = ""
        if word == "in" or answer == "folder":
            error = self._bring_in(root, target, mine, theirs, record, bool(answer))
        elif word == "out" or answer == "mine":
            if answer and not self._backups.keep(target, theirs["tree"], "folder-copy"):
                error = "failed"
            else:
                self._write_out(root, target, mine["tree"], theirs, record)
        elif word == "same" and mine["save"]:
            self._remember(root, target, mine["save"], theirs["before"])
        if error:
            return {"ok": True, "ask": "failed", "why": error, "answers": ["skip"], "key": now,
                    "game": self._title_of(target["gameId"])}
        return {"ok": True}

    def after(self, target: dict) -> None:
        if not self.takes(target):
            return
        root = self.root()
        if root is None:
            self.say_gone(target)
            return
        try:
            self._fetch(root, target["title"])
            with self._held(root / target["title"]):
                found = self._found(root, target, wait=True)
                if found is None:
                    return
                mine, theirs, record = found
                word = decide(mine, theirs, record)
                if word == "out":
                    self._write_out(root, target, mine["tree"], theirs, record)
                elif word == "same" and mine["save"]:
                    self._remember(root, target, mine["save"], theirs["before"])
                elif mine["save"] and mine["save"] != record["same"]:
                    self._save_record(root, target, {**record, "mine": mine["save"], "at": int(time.time())})
                    if not theirs["problem"]:
                        self._say("clash", target)
        except ERRORS as e:
            decky.logger.warning("save folder: couldn't copy the save of %s out (%s: %s)", target["title"],
                                 type(e).__name__, e)
            self._say("write", target)

    def _found(self, root: Path, target: dict, wait: bool = False):
        tree = xbox_saves.look(target["paths"][0], target["title"], wait)
        if tree is None:
            return None
        files = xbox_saves.sums(tree)
        mine = {"tree": tree, "files": files, "save": xbox_saves.checksum(files) if xbox_saves.is_save(tree) else ""}
        theirs = read_folder(root / target["title"])
        return mine, theirs, self._record(root, target, theirs["save"])

    def _bring_in(self, root: Path, target: dict, mine: dict, theirs: dict, record: dict, asked: bool) -> str:
        tree = dict(theirs["tree"])
        if theirs["note"] is None:
            for part in set(xbox_saves.PARTS) - set(tree):
                tree.update({name: row for name, row in mine["tree"].items() if name.split("/")[0] == part})
        error = self._backups.put_drive(target, tree, "folder")
        if error:
            return error
        decky.logger.info("save folder: %s plays the save from the save folder", target["title"])
        if asked:
            self._write_out(root, target, tree, theirs, record, mine["save"])
        else:
            self._remember(root, target, theirs["save"], theirs["before"])
        return ""

    def _write_out(self, root: Path, target: dict, tree: dict, theirs: dict, record: dict, *older) -> None:
        folder = root / target["title"]
        files = xbox_saves.sums(tree)
        save = xbox_saves.checksum(files)
        named = theirs["note"]["files"] if theirs["note"] is not None else {}
        seen = all(theirs["files"].get(name) == digest for name, digest in named.items())
        before = [theirs["save"], xbox_saves.checksum(named) if named and seen else "", *older, *theirs["before"], record["same"], *record["before"]]
        before = [each for each in dict.fromkeys(before) if each and each != save][:BEFORE_MAX]
        note = {"schemaVersion": SCHEMA_VERSION, "titleId": target["title"], "game": self._title_of(target["gameId"]),
                "at": int(time.time()), "files": files, "marks": xbox_saves.marks_of(tree), "before": before}
        write_folder(folder, root, tree, theirs, note)
        again = read_folder(folder)
        if again["files"] != files or again["note"] is None or again["note"]["files"] != files:
            raise wii_saves.Refused("the save folder reads back different")
        self._remember(root, target, save, before)
        decky.logger.info("save folder: copied the save of %s to the save folder", target["title"])

    def _record_path(self, root, target: dict) -> Path:
        where = xbox_saves.checksum({"folder": str(root or ""), "image": os.path.realpath(target["paths"][0])})
        return self._records / f"{target['title']}-{where[:16]}.json"

    def _record(self, root: Path, target: dict, theirs: str) -> dict:
        own, last = self._read_record(root, target), self._read_record(None, target)
        if last is not None and (own is None or (theirs and last["same"] == theirs)):
            return last
        return own or _record_of({})

    def _read_record(self, root, target: dict):
        raw = load_json_file(self._record_path(root, target), {})
        return _record_of(raw) if isinstance(raw, dict) and raw and not is_newer_schema(raw, SCHEMA_VERSION) else None

    def _remember(self, root: Path, target: dict, save: str, before: list) -> None:
        old = self._read_record(root, target)
        if old is None or old["same"] != save or old["before"] != before:
            self._save_record(root, target, {"same": save, "mine": save, "at": int(time.time()), "before": before})

    def _save_record(self, root: Path, target: dict, record: dict) -> None:
        ensure_dir(self._records)
        with durable_writes():
            for place in (root, None):
                save_json_file(self._record_path(place, target), {"schemaVersion": SCHEMA_VERSION, **record}, compact=True)

    def say_gone(self, target: dict) -> None:
        self._say("missing", target)

    def _say(self, word: str, target: dict) -> None:
        decky.logger.info("save folder: %s, %s", target["title"], word)
        self._notify(LINES[word], {"game": self._title_of(target["gameId"])})


def _record_of(raw: dict) -> dict:
    return {"same": str(raw.get("same") or ""), "mine": str(raw.get("mine") or ""), "at": to_int(raw.get("at"), 0),
            "before": _texts(raw.get("before"))}


def _gives_way(there: dict, found: dict) -> bool:
    if there["problem"] or there["arriving"]:
        return False
    noted = there["note"]["files"] if there["note"] is not None else {}
    if there["note"] is not None and (xbox_saves.checksum(noted) not in found["before"] or found["save"] in there["before"]):
        return False
    return all(digest in (found["files"].get(name), noted.get(name)) for name, digest in there["files"].items())


def _whole(found: dict) -> bool:
    return not found["problem"] and not found["arriving"] and (found["note"] is None or found["note"]["files"] == found["files"])


def decide(mine: dict, theirs: dict, record: dict) -> str:
    same = record["same"]
    if theirs["problem"]:
        return theirs["problem"]
    if theirs["arriving"]:
        return "coming"
    note = theirs["note"]
    noted = xbox_saves.checksum(note["files"]) if note is not None else ""
    whole = note is None or note["files"] == theirs["files"]
    if not whole:
        ours = noted == same and mine["save"] and all(
            theirs["files"].get(name) in (mine["files"].get(name), note["files"].get(name))
            for name in {*theirs["files"], *mine["files"], *note["files"]})
        return "out" if ours else "mixed"
    if not theirs["save"]:
        return "out" if mine["save"] else "same"
    if theirs["save"] == mine["save"]:
        return "same" if note is not None else "out"
    if note is None and theirs["save"] != same:
        return "planted"
    if not mine["save"]:
        return "in"
    if theirs["save"] == same:
        return "out"
    if mine["save"] in theirs["before"] and same in ("", mine["save"]) and theirs["save"] not in record["before"]:
        return "in"
    return "both"


def read_folder(folder: Path) -> dict:
    found = {"problem": "", "arriving": False, "note": None, "tree": {}, "files": {}, "save": "", "before": [], "at": 0,
             "left": []}
    if not os.path.lexists(folder):
        return found
    try:
        if os.path.islink(folder):
            raise wii_saves.Refused("the game's folder is a link")
        note = _read_note(folder)
        if is_newer_schema(note, SCHEMA_VERSION):
            return {**found, "problem": "newer"}
        names = _read_files(folder, note["marks"] if note is not None else {}, found)
        tree = xbox_saves.marked(names, note["marks"] if note is not None else {})
    except (wii_saves.Refused, ValueError, NotADirectoryError, PermissionError) as e:
        decky.logger.warning("save folder: the files of %s can't be used (%s: %s)", folder.name, type(e).__name__, e)
        return {**found, "problem": "unusable"}
    files = xbox_saves.sums(tree)
    if note is not None:
        found.update(note=note, before=note["before"])
        if files == note["files"]:
            found["at"] = note["at"]
            for name in sorted(note["marks"]):
                if name not in names and os.path.dirname(name) in {"", *names} and _fits(os.path.basename(name)):
                    names[name] = None
            tree = xbox_saves.marked(names, note["marks"])
    return {**found, "tree": tree, "files": files,
            "save": xbox_saves.checksum(files) if xbox_saves.is_save(tree) else ""}


def _read_note(folder: Path):
    path = folder / NOTE
    try:
        if os.lstat(path).st_size > NOTE_MAX:
            raise wii_saves.Refused("the note is too large")
        raw = json.loads(wii_saves.read_plain(path))
    except FileNotFoundError:
        return None
    if is_newer_schema(raw, SCHEMA_VERSION):
        return raw
    if not isinstance(raw, dict) or not isinstance(raw.get("files"), dict) or not isinstance(raw.get("marks"), dict):
        raise ValueError("not a note")
    return {"files": {str(name): str(digest) for name, digest in raw["files"].items()}, "marks": raw["marks"],
            "before": _texts(raw.get("before")), "at": to_int(raw.get("at"), 0)}


def _texts(raw) -> list:
    return [each for each in raw if isinstance(each, str)][:BEFORE_MAX] if isinstance(raw, list) else []


def _read_files(folder: Path, marks: dict, found: dict) -> dict:
    names, taken, left = {}, set(), SAVE_MAX
    found["arriving"] = any(name.startswith(ARRIVING) and not name.startswith(TEMP) for name in os.listdir(folder))
    for part in xbox_saves.PARTS:
        if not os.path.lexists(folder / part):
            continue
        if not stat.S_ISDIR(os.lstat(folder / part).st_mode):
            raise wii_saves.Refused(f"{part} isn't a folder")
        names[part] = None
        for above, dirs, files in os.walk(folder / part, onerror=wii_saves._raise):
            inside = os.path.relpath(above, folder)
            for name in [*dirs, *files]:
                relative = f"{inside}/{name}"
                if name.startswith(TEMP):
                    found["left"].append(relative)
                    continue
                if name.startswith(ARRIVING):
                    found["arriving"] = True
                    continue
                if relative not in marks and (name.startswith(".") or name.lower() in LEFT_BY_PCS
                                              or wii_saves.CONFLICT_MARK in name):
                    if name in dirs:
                        dirs.remove(name)
                    continue
                if not _fits(name) or relative.lower() in taken:
                    raise wii_saves.Refused("a name the Xbox can't hold")
                taken.add(relative.lower())
                try:
                    entry = os.lstat(folder / relative)
                    if stat.S_ISLNK(entry.st_mode):
                        raise wii_saves.Refused("a link")
                    left -= entry.st_size
                    if left < 0:
                        raise wii_saves.Refused("too large for a save")
                    names[relative] = None if name in dirs else wii_saves.read_plain(folder / relative)
                    found["at"] = max(found["at"], int(entry.st_mtime))
                except FileNotFoundError:
                    found["arriving"] = True
    return names


def _fits(name: str) -> bool:
    try:
        return name not in ("", ".", "..") and len(name.encode("latin-1")) <= NAME_MAX
    except UnicodeEncodeError:
        return False


def write_folder(folder: Path, root: Path, tree: dict, old: dict, note, unchanged: bool = False) -> None:
    files = {name: data for name, (_attributes, _times, data) in tree.items() if data is not None}
    folders = {name for name, row in tree.items() if row[2] is None}
    ensure_dir(folder, trusted=root)
    for name in old["left"]:
        _drop(os.unlink, folder / name, root)
    staged = []
    try:
        for number, (name, data) in enumerate(files.items()):
            path = folder / name
            ensure_dir(path.parent, trusted=root)
            temp = path.with_name(f"{TEMP}{number}.tmp")
            staged.append((temp, path))
            with exclusive_file(temp, trusted=root, replace=True) as out:
                out.write(data)
                out.flush()
                os.fsync(out.fileno())
        if unchanged and read_folder(folder)["files"] != old["files"]:
            raise wii_saves.Refused("somebody else wrote there meanwhile")
        for name in old["files"]:
            if name not in files:
                _drop(os.unlink, folder / name, root)
        while staged:
            temp, path = staged[0]
            _move(temp, root, path, root)
            staged.pop(0)
    finally:
        for temp, _path in staged:
            try:
                _drop(os.unlink, temp, root)
            except OSError:
                pass
    for name in folders:
        ensure_dir(folder / name, trusted=root)
    for name in sorted((name for name, row in old["tree"].items() if row[2] is None and name not in folders), reverse=True):
        try:
            _drop(os.rmdir, folder / name, root)
        except OSError:
            pass
    for name in {os.path.dirname(name) for name in files}:
        _to_disk(folder / name)
    if note is not None:
        with atomic_file(folder / NOTE, trusted=root, tmp_name=f"{TEMP}note.tmp") as out:
            out.write(json.dumps(note, ensure_ascii=False, indent=1).encode("utf-8"))
            out.flush()
            os.fsync(out.fileno())
    _to_disk(folder)


def _to_disk(folder: Path) -> None:
    try:
        _sync_dir(folder)
    except OSError:
        pass
