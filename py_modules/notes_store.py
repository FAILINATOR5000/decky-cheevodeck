from pathlib import Path

import secrets
import threading
import time

import data_transfer
from settings_store import _NOTE_COLOR_OPTIONS
from utils import (
    NewerSchemaFile,
    NOTE_STORED_MAX_LEN,
    TAG_MAX_LEN,
    TAG_PREFIX_PATTERN,
    TAG_STRIP_PATTERN,
    clean_tag_prefix,
    ensure_dir,
    game_id_from_key,
    is_newer_schema,
    is_real_dir,
    keep_game_id,
    load_json_file,
    norm_game_id,
    read_store_file,
    refuse_newer_file,
    refuses_newer_schema,
    report_newer_schema,
    save_json_file,
    to_int,
)


NOTE_TITLE_MAX_LEN = 80
NOTE_BODY_MAX_LEN = NOTE_STORED_MAX_LEN

NOTE_TAG_MAX_LEN = TAG_MAX_LEN

TAG_VOCAB_LIMIT = 20

_ALLOWED_SORT_MODES = {"newest", "oldest", "manual"}
_ALLOWED_REMINDER_MODES = {"off", "once", "every"}

_ALLOWED_REMINDER_UNITS = {"minutes", "hours", "days"}
_REMINDER_UNIT_MINUTES = {"minutes": 1, "hours": 60, "days": 60 * 24}

_RESERVED_TAG_KEYS = {"completed"}

REMINDER_MIN_MINUTES = 1
REMINDER_MAX_MINUTES = 60 * 24 * 365

UNTAGGED_COLLAPSE_KEY = "__UNTAGGED__"
COMPLETED_COLLAPSE_KEY = "__COMPLETED__"

COLLAPSE_KEY_MAX_LEN = 64
MAX_COLLAPSED_KEYS = 400

_TAG_PREFIX_PATTERN = TAG_PREFIX_PATTERN

CURRENT_SCHEMA_VERSION = 1


def _collapse_key(note) -> str:
    if not isinstance(note, dict):
        return UNTAGGED_COLLAPSE_KEY
    if note.get("completedAt") is not None:
        return COMPLETED_COLLAPSE_KEY
    body = note.get("body")
    if not isinstance(body, str):
        return UNTAGGED_COLLAPSE_KEY
    match = _TAG_PREFIX_PATTERN.match(body)
    if not match:
        return UNTAGGED_COLLAPSE_KEY
    key = match.group(1).strip().lower()
    if not key or key in _RESERVED_TAG_KEYS:
        return UNTAGGED_COLLAPSE_KEY
    return key


def _live_collapse_keys(notes) -> set:
    return {_collapse_key(note) for note in notes}


REMINDER_CLOCK_SKEW_SECONDS = 60


def reminder_due_at(note):
    if note.get("reminderMode") not in ("once", "every"):
        return None
    if note.get("completedAt") is not None:
        return None
    try:
        every_seconds = int(note.get("reminderEveryMinutes")) * 60
    except (TypeError, ValueError):
        return None
    if every_seconds <= 0:
        return None
    try:
        last = int(note.get("reminderLastFiredAt"))
    except (TypeError, ValueError):
        return 0
    return last + every_seconds


def reminder_is_due(note, now_ts) -> bool:
    due_at = reminder_due_at(note)
    if due_at is None:
        return False
    if now_ts >= due_at:
        return True
    return to_int(note.get("reminderLastFiredAt"), 0) > now_ts + REMINDER_CLOCK_SKEW_SECONDS


class NotesStore:
    """Per-game free-form notes, one JSON file per game.

    Storage layout: ``<notes_dir>/<gameid>.json``. One file per game, all its
    notes inside, plus the per-game top-level fields: sortMode, tagVocabulary,
    schemaVersion. One file per game keeps reorder writes atomic and gives the
    reminder service one read per tick.

    Threading: every public method that touches a game's file does so under
    that game's lock. The master lock guards the lock dict itself and is only
    held long enough to look up or create an entry, never at the same time as a
    per-game lock. The same shape as SettingsStore's tracked-file locking,
    lifted on purpose so anyone reading both files sees the same pattern.

    threading.Lock rather than asyncio.Lock because the reminder service runs
    on its own OS thread rather than on the event loop, so what is needed is a
    primitive that serializes across threads. RPC handlers calling in from the
    loop block briefly on contention, but the read-modify-write here is
    microsecond-scale so the loop hitch is invisible.
    """

    def __init__(self, *, notes_dir: Path):
        self._notes_dir = notes_dir

        self._notes_master_lock = threading.Lock()
        self._notes_game_locks: dict[str, threading.Lock] = {}
        self._milestone_event = None
        self.touch = keep_game_id

    def set_milestone_event(self, record) -> None:
        self._milestone_event = record

    def _count(self, kind) -> None:
        if self._milestone_event is not None:
            self._milestone_event(kind)

    def repoint(self, notes_dir: Path) -> None:
        with self._notes_master_lock:
            self._notes_dir = notes_dir

    def _game_key(self, game_id) -> str | None:
        normalized = norm_game_id(game_id)
        if normalized is None:
            return None
        normalized = self.touch("notes", normalized)
        return str(normalized)

    def _path_for_game_key(self, key: str, notes_dir: Path) -> Path:
        if game_id_from_key(key) is None:
            raise ValueError(f"invalid notes game key: {key!r}")
        return notes_dir / f"{key}.json"

    def _lock_for_game(self, key: str) -> threading.Lock:
        with self._notes_master_lock:
            lock = self._notes_game_locks.get(key)
            if lock is None:
                lock = threading.Lock()
                self._notes_game_locks[key] = lock
            return lock

    def _load_raw(self, key: str, notes_dir: Path) -> dict:
        path = self._path_for_game_key(key, notes_dir)
        raw = load_json_file(path, {})
        if not isinstance(raw, dict):
            return self._empty_entry(int(key))

        if is_newer_schema(raw, CURRENT_SCHEMA_VERSION):
            report_newer_schema(path)
            return self._empty_entry(int(key))

        schema = to_int(raw.get("schemaVersion", 0), 0)
        if schema != CURRENT_SCHEMA_VERSION:
            return self._empty_entry(int(key))

        return self._normalize_entry(raw, int(key))

    def _save_raw(self, key: str, entry: dict, notes_dir: Path) -> None:
        path = self._path_for_game_key(key, notes_dir)
        entry["collapsedTags"] = self._sanitize_collapsed(
            entry.get("collapsedTags") or [],
            _live_collapse_keys(entry.get("notes") or []),
        )
        refuse_newer_file(path, CURRENT_SCHEMA_VERSION)
        ensure_dir(notes_dir)
        save_json_file(path, entry, compact=True)

    def _empty_entry(self, game_id: int) -> dict:
        return {
            "gameId": game_id,
            "schemaVersion": CURRENT_SCHEMA_VERSION,
            "sortMode": "newest",
            "tagVocabulary": [],
            "collapsedTags": [],
            "notes": [],
        }

    def _clean_title(self, raw) -> str:
        if not isinstance(raw, str):
            return ""
        return raw.strip()[:NOTE_TITLE_MAX_LEN]

    def _clean_body(self, raw) -> str:
        if not isinstance(raw, str):
            return ""
        return raw.strip()[:NOTE_BODY_MAX_LEN]

    def _clean_tag(self, raw):
        if not isinstance(raw, str):
            return None
        cleaned = TAG_STRIP_PATTERN.sub("", raw).strip()[:NOTE_TAG_MAX_LEN]
        if not cleaned:
            return None
        if cleaned.lower() in _RESERVED_TAG_KEYS:
            return None
        return cleaned

    def _clean_color(self, raw) -> str:
        if raw in _NOTE_COLOR_OPTIONS:
            return raw
        return "default"

    def _clean_sort_mode(self, raw) -> str:
        if raw in _ALLOWED_SORT_MODES:
            return raw
        return "newest"

    def _clean_reminder(self, mode_raw, every_raw, value_raw, unit_raw):
        mode = mode_raw if mode_raw in _ALLOWED_REMINDER_MODES else "off"
        if mode == "off":
            return ("off", None, None, None)

        every = to_int(every_raw, 0)
        if every < REMINDER_MIN_MINUTES or every > REMINDER_MAX_MINUTES:
            return ("off", None, None, None)

        unit = unit_raw if unit_raw in _ALLOWED_REMINDER_UNITS else "minutes"
        value = to_int(value_raw, 0)
        if value <= 0 or unit == "minutes":
            value = every
            unit = "minutes"
        elif value * _REMINDER_UNIT_MINUTES[unit] != every:
            unit = "minutes"
            for candidate in ("days", "hours"):
                if every % _REMINDER_UNIT_MINUTES[candidate] == 0:
                    unit = candidate
                    break
            value = every // _REMINDER_UNIT_MINUTES[unit]
        return (mode, every, value, unit)

    def _normalize_note(self, raw):
        if not isinstance(raw, dict):
            return None

        note_id = raw.get("id")
        if not isinstance(note_id, str) or not note_id:
            return None

        body = self._clean_body(raw.get("body"))
        if not body:
            return None

        reminder_mode, reminder_every, reminder_value, reminder_unit = self._clean_reminder(
            raw.get("reminderMode"),
            raw.get("reminderEveryMinutes"),
            raw.get("reminderEveryValue"),
            raw.get("reminderEveryUnit"),
        )

        created = to_int(raw.get("createdAt"), 0)
        updated = to_int(raw.get("updatedAt"), created)
        last_fired = raw.get("reminderLastFiredAt")
        if last_fired is not None:
            last_fired = to_int(last_fired, 0) or None

        completed_at = raw.get("completedAt")
        if completed_at is not None:
            completed_at = to_int(completed_at, 0) or None

        return {
            "id": note_id,
            "title": self._clean_title(raw.get("title")),
            "body": body,
            "tag": self._clean_tag(raw.get("tag")),
            "color": self._clean_color(raw.get("color")),
            "createdAt": created,
            "updatedAt": updated,
            "manualOrder": to_int(raw.get("manualOrder"), 0),
            "reminderMode": reminder_mode,
            "reminderEveryMinutes": reminder_every,
            "reminderEveryValue": reminder_value,
            "reminderEveryUnit": reminder_unit,
            "reminderLastFiredAt": last_fired,
            "completedAt": completed_at,
            "showFiredDot": bool(raw.get("showFiredDot", False)),
        }

    def _normalize_entry(self, raw: dict, game_id: int) -> dict:
        notes = []
        for raw_note in raw.get("notes", []) or []:
            cleaned = self._normalize_note(raw_note)
            if cleaned is not None:
                notes.append(cleaned)

        notes.sort(key=lambda n: n["manualOrder"])
        for index, note in enumerate(notes):
            note["manualOrder"] = index

        tag_vocab_raw = raw.get("tagVocabulary", []) or []
        seen = set()
        tag_vocab = []
        for tag_raw in tag_vocab_raw:
            cleaned = self._clean_tag(tag_raw)
            if cleaned is None:
                continue
            lower = cleaned.lower()
            if lower in seen:
                continue
            seen.add(lower)
            tag_vocab.append(cleaned)
            if len(tag_vocab) >= TAG_VOCAB_LIMIT:
                break

        return {
            "gameId": game_id,
            "schemaVersion": CURRENT_SCHEMA_VERSION,
            "sortMode": self._clean_sort_mode(raw.get("sortMode")),
            "tagVocabulary": tag_vocab,
            "collapsedTags": self._sanitize_collapsed(
                raw.get("collapsedTags"),
                _live_collapse_keys(notes),
            ),
            "notes": notes,
        }

    def _sanitize_collapsed(self, raw, live_keys: set) -> list:
        """Filter a persisted collapsed-section list down to keys that still
        have notes under them.

        Takes whatever was on disk or came in over IPC plus the set of keys
        the page would render right now, and returns the keys present in
        both, deduped and capped. Non-strings and overlong keys are dropped.
        """
        if not isinstance(raw, list):
            return []

        out = []
        seen = set()
        for entry in raw:
            if not isinstance(entry, str):
                continue
            key = entry.strip()
            if not key or len(key) > COLLAPSE_KEY_MAX_LEN or key in seen:
                continue
            if key not in live_keys:
                continue
            seen.add(key)
            out.append(key)
            if len(out) >= MAX_COLLAPSED_KEYS:
                break
        return out

    def _add_tag_to_vocab(self, entry: dict, tag) -> None:
        if tag is None:
            return
        lower = tag.lower()
        vocab = entry["tagVocabulary"]
        entry["tagVocabulary"] = [tag] + [t for t in vocab if t.lower() != lower]
        del entry["tagVocabulary"][TAG_VOCAB_LIMIT:]

    def _sorted_notes_for_return(self, entry: dict) -> list:
        notes = list(entry["notes"])
        mode = entry["sortMode"]
        if mode == "newest":
            notes.sort(key=lambda n: n["createdAt"], reverse=True)
        elif mode == "oldest":
            notes.sort(key=lambda n: n["createdAt"])
        else:
            notes.sort(key=lambda n: n["manualOrder"])
        return notes

    def _new_note_id(self) -> str:
        return f"note_{secrets.token_urlsafe(8)}"

    def load_notes_for_game(self, game_id) -> dict:
        key = self._game_key(game_id)
        if key is None:
            return self._empty_entry(0)

        lock = self._lock_for_game(key)
        with lock:
            notes_dir = self._notes_dir
            entry = self._load_raw(key, notes_dir)

        response = dict(entry)
        response["notes"] = self._sorted_notes_for_return(entry)
        response["pendingReminderBadge"] = any(
            bool(n.get("showFiredDot")) for n in entry.get("notes", [])
        )
        return response

    @refuses_newer_schema
    def create_note(
        self,
        game_id,
        *,
        title: str = "",
        body: str = "",
        tag=None,
        color: str = "default",
        reminder_mode: str = "off",
        reminder_every_minutes=None,
        reminder_every_value=None,
        reminder_every_unit=None,
    ) -> dict:
        key = self._game_key(game_id)
        if key is None:
            return {"ok": False, "error": "invalid_game_id"}

        clean_body = clean_tag_prefix(self._clean_body(body))
        if not clean_body:
            return {"ok": False, "error": "empty_body"}

        clean_title = self._clean_title(title)
        clean_tag = self._clean_tag(tag)
        clean_color = self._clean_color(color)
        mode, every, every_value, every_unit = self._clean_reminder(
            reminder_mode,
            reminder_every_minutes,
            reminder_every_value,
            reminder_every_unit,
        )

        now = int(time.time())
        new_note = {
            "id": self._new_note_id(),
            "title": clean_title,
            "body": clean_body,
            "tag": clean_tag,
            "color": clean_color,
            "createdAt": now,
            "updatedAt": now,
            "manualOrder": 0,
            "reminderMode": mode,
            "reminderEveryMinutes": every,
            "reminderEveryValue": every_value,
            "reminderEveryUnit": every_unit,
            "reminderLastFiredAt": now if mode != "off" else None,
            "completedAt": None,
        }

        lock = self._lock_for_game(key)
        with lock:
            notes_dir = self._notes_dir
            entry = self._load_raw(key, notes_dir)
            for existing in entry["notes"]:
                existing["manualOrder"] += 1
            entry["notes"].insert(0, new_note)
            self._add_tag_to_vocab(entry, clean_tag)
            self._save_raw(key, entry, notes_dir)
            collapsed = list(entry["collapsedTags"])

        self._count("note_created")
        if mode != "off":
            self._count("note_reminder")
        return {"ok": True, "note": new_note, "collapsedTags": collapsed}

    @refuses_newer_schema
    def update_note(
        self,
        game_id,
        note_id: str,
        *,
        title: str = "",
        body: str = "",
        tag=None,
        color: str = "default",
        reminder_mode: str = "off",
        reminder_every_minutes=None,
        reminder_every_value=None,
        reminder_every_unit=None,
        reset_reminder_timer: bool = False,
    ) -> dict:
        key = self._game_key(game_id)
        if key is None:
            return {"ok": False, "error": "invalid_game_id"}
        if not isinstance(note_id, str) or not note_id:
            return {"ok": False, "error": "invalid_note_id"}

        clean_body = clean_tag_prefix(self._clean_body(body))
        if not clean_body:
            return self.delete_note(game_id, note_id)

        clean_title = self._clean_title(title)
        clean_tag = self._clean_tag(tag)
        clean_color = self._clean_color(color)
        mode, every, every_value, every_unit = self._clean_reminder(
            reminder_mode,
            reminder_every_minutes,
            reminder_every_value,
            reminder_every_unit,
        )

        lock = self._lock_for_game(key)
        with lock:
            notes_dir = self._notes_dir
            entry = self._load_raw(key, notes_dir)
            target = None
            for note in entry["notes"]:
                if note["id"] == note_id:
                    target = note
                    break
            if target is None:
                return {"ok": False, "error": "not_found"}

            now = int(time.time())
            was_on = target["reminderMode"] != "off"
            will_be_on = mode != "off"

            target["title"] = clean_title
            target["body"] = clean_body
            target["tag"] = clean_tag
            target["color"] = clean_color
            target["reminderMode"] = mode
            target["reminderEveryMinutes"] = every
            target["reminderEveryValue"] = every_value
            target["reminderEveryUnit"] = every_unit
            target["updatedAt"] = now

            if not will_be_on:
                target["reminderLastFiredAt"] = None
            elif not was_on:
                target["reminderLastFiredAt"] = now
            elif reset_reminder_timer:
                target["reminderLastFiredAt"] = now

            self._add_tag_to_vocab(entry, clean_tag)
            self._save_raw(key, entry, notes_dir)
            collapsed = list(entry["collapsedTags"])

        if will_be_on and not was_on:
            self._count("note_reminder")
        return {"ok": True, "note": target, "collapsedTags": collapsed}

    @refuses_newer_schema
    def delete_note(self, game_id, note_id: str) -> dict:
        key = self._game_key(game_id)
        if key is None:
            return {"ok": False, "error": "invalid_game_id"}
        if not isinstance(note_id, str) or not note_id:
            return {"ok": False, "error": "invalid_note_id"}

        lock = self._lock_for_game(key)
        with lock:
            notes_dir = self._notes_dir
            entry = self._load_raw(key, notes_dir)
            before = len(entry["notes"])
            entry["notes"] = [n for n in entry["notes"] if n["id"] != note_id]
            if len(entry["notes"]) == before:
                return {"ok": False, "error": "not_found"}

            for index, note in enumerate(entry["notes"]):
                note["manualOrder"] = index

            self._save_raw(key, entry, notes_dir)
            collapsed = list(entry["collapsedTags"])

        return {"ok": True, "deletedId": note_id, "collapsedTags": collapsed}

    @refuses_newer_schema
    def reorder_notes(self, game_id, ordered_ids) -> dict:
        key = self._game_key(game_id)
        if key is None:
            return {"ok": False, "error": "invalid_game_id"}
        if not isinstance(ordered_ids, (list, tuple)):
            return {"ok": False, "error": "invalid_order"}

        lock = self._lock_for_game(key)
        with lock:
            notes_dir = self._notes_dir
            entry = self._load_raw(key, notes_dir)
            by_id = {note["id"]: note for note in entry["notes"]}

            new_order = []
            seen = set()
            for note_id in ordered_ids:
                if not isinstance(note_id, str):
                    continue
                if note_id in seen:
                    continue
                note = by_id.get(note_id)
                if note is None:
                    continue
                seen.add(note_id)
                new_order.append(note)

            leftovers = [n for n in entry["notes"] if n["id"] not in seen]
            leftovers.sort(key=lambda n: n["manualOrder"])
            new_order.extend(leftovers)

            for index, note in enumerate(new_order):
                note["manualOrder"] = index
            entry["notes"] = new_order

            self._save_raw(key, entry, notes_dir)

        return {"ok": True}

    @refuses_newer_schema
    def set_collapsed_tags(self, game_id, tags) -> dict:
        """Replace the per-game list of collapsed section keys.

        Absolute rather than a per-key toggle, so the last write wins and a
        dropped intermediate costs nothing. Keys with no notes under them are
        discarded, which is what keeps a re-created tag expanded.
        """
        key = self._game_key(game_id)
        if key is None:
            return {"ok": False, "error": "invalid_game_id"}
        if not isinstance(tags, list):
            tags = []

        lock = self._lock_for_game(key)
        with lock:
            notes_dir = self._notes_dir
            entry = self._load_raw(key, notes_dir)
            entry["collapsedTags"] = self._sanitize_collapsed(
                tags,
                _live_collapse_keys(entry["notes"]),
            )
            self._save_raw(key, entry, notes_dir)
            collapsed = list(entry["collapsedTags"])

        return {"ok": True, "collapsedTags": collapsed}

    @refuses_newer_schema
    def set_sort_mode(self, game_id, mode: str) -> dict:
        key = self._game_key(game_id)
        if key is None:
            return {"ok": False, "error": "invalid_game_id"}

        cleaned = self._clean_sort_mode(mode)
        lock = self._lock_for_game(key)
        with lock:
            notes_dir = self._notes_dir
            entry = self._load_raw(key, notes_dir)
            entry["sortMode"] = cleaned
            self._save_raw(key, entry, notes_dir)

        return {"ok": True, "sortMode": cleaned}

    @refuses_newer_schema
    def stamp_reminder_fired(self, game_id, note_id: str, now_ts=None, on_stamped=None) -> dict:
        key = self._game_key(game_id)
        if key is None:
            return {"ok": False, "error": "invalid_game_id"}
        if not isinstance(note_id, str) or not note_id:
            return {"ok": False, "error": "invalid_note_id"}

        if now_ts is None:
            now = int(time.time())
        else:
            now = to_int(now_ts, int(time.time()))

        lock = self._lock_for_game(key)
        with lock:
            notes_dir = self._notes_dir
            entry = self._load_raw(key, notes_dir)
            target = None
            for note in entry["notes"]:
                if note["id"] == note_id:
                    target = note
                    break
            if target is None:
                return {"ok": False, "error": "not_found"}

            if not reminder_is_due(target, now):
                return {"ok": False, "error": "not_due"}

            target["reminderLastFiredAt"] = now
            target["showFiredDot"] = True
            if target["reminderMode"] == "once":
                target["reminderMode"] = "off"
                target["reminderEveryMinutes"] = None

            self._save_raw(key, entry, notes_dir)
            if on_stamped is not None:
                on_stamped(target)

        return {"ok": True, "note": target}

    @refuses_newer_schema
    def set_show_fired_dot(self, game_id, note_id: str, value: bool) -> dict:
        key = self._game_key(game_id)
        if key is None:
            return {"ok": False, "error": "invalid_game_id"}
        if not isinstance(note_id, str) or not note_id:
            return {"ok": False, "error": "invalid_note_id"}

        flag = bool(value)
        lock = self._lock_for_game(key)
        with lock:
            notes_dir = self._notes_dir
            entry = self._load_raw(key, notes_dir)
            target = None
            for note in entry["notes"]:
                if note["id"] == note_id:
                    target = note
                    break
            if target is None:
                return {"ok": False, "error": "not_found"}

            target["showFiredDot"] = flag
            self._save_raw(key, entry, notes_dir)

        return {"ok": True, "note": target}

    @refuses_newer_schema
    def mark_note_completed(self, game_id, note_id: str, completed: bool) -> dict:
        key = self._game_key(game_id)
        if key is None:
            return {"ok": False, "error": "invalid_game_id"}
        if not isinstance(note_id, str) or not note_id:
            return {"ok": False, "error": "invalid_note_id"}

        flag = bool(completed)
        lock = self._lock_for_game(key)
        with lock:
            notes_dir = self._notes_dir
            entry = self._load_raw(key, notes_dir)
            target = None
            for note in entry["notes"]:
                if note["id"] == note_id:
                    target = note
                    break
            if target is None:
                return {"ok": False, "error": "not_found"}

            now = int(time.time())
            newly_completed = flag and target["completedAt"] is None
            if flag:
                target["completedAt"] = now
                target["showFiredDot"] = False
            else:
                target["completedAt"] = None
                if target["reminderMode"] != "off":
                    target["reminderLastFiredAt"] = now

            self._save_raw(key, entry, notes_dir)
            collapsed = list(entry["collapsedTags"])

        if newly_completed:
            self._count("note_completed")
        return {"ok": True, "note": target, "collapsedTags": collapsed}

    def file_for_game(self, game_id) -> Path:
        return self._path_for_game_key(str(self._game_key(game_id)), self._notes_dir)

    def port_game(self, notes_dir: Path, old: int, new: int) -> str:
        old_key, new_key = str(old), str(new)
        first, second = sorted((old_key, new_key))
        with self._lock_for_game(first), self._lock_for_game(second):
            if not is_real_dir(notes_dir):
                return "none"
            source = self._path_for_game_key(old_key, notes_dir)
            found, raw = read_store_file(source)
            if found == "missing":
                return "none"
            held, kept = read_store_file(self._path_for_game_key(new_key, notes_dir))
            if found != "ok" or held not in ("ok", "missing"):
                return "stuck"

            incoming = self._normalize_entry(raw, new)
            entry = self._normalize_entry(kept, new) if held == "ok" else self._empty_entry(new)
            have = {note["id"] for note in entry["notes"]}
            notes = entry["notes"] + [note for note in incoming["notes"] if note["id"] not in have]
            for index, note in enumerate(notes):
                note["manualOrder"] = index
            collapsed = entry["collapsedTags"] + [
                key for key in incoming["collapsedTags"] if key not in entry["collapsedTags"]
            ]
            merged = {
                "gameId": new,
                "schemaVersion": CURRENT_SCHEMA_VERSION,
                "sortMode": entry["sortMode"] if held == "ok" else incoming["sortMode"],
                "tagVocabulary": data_transfer.merge_vocab(entry["tagVocabulary"], incoming["tagVocabulary"]),
                "collapsedTags": collapsed,
                "notes": notes,
            }
            self._save_raw(new_key, merged, notes_dir)
            source.unlink(missing_ok=True)
        return "moved"

    def import_notes(self, game_id, incoming, mode, *, now, backup) -> dict:
        key = self._game_key(game_id)
        if key is None:
            return {"ok": False, "error": "no_game"}
        notes = []
        for raw in incoming["notes"]:
            note = self._normalize_note(raw)
            if note is None:
                return {"ok": False, "error": "payload_mismatch"}
            notes.append(data_transfer.imported_note(note, now, REMINDER_CLOCK_SKEW_SECONDS))
        vocab = self._normalize_entry({"tagVocabulary": incoming["tagVocabulary"]}, int(key))["tagVocabulary"]

        with self._lock_for_game(key):
            notes_dir = self._notes_dir
            path = self._path_for_game_key(key, notes_dir)
            try:
                refuse_newer_file(path, CURRENT_SCHEMA_VERSION)
            except NewerSchemaFile:
                return {"ok": False, "error": "newer_schema"}
            entry = self._load_raw(key, notes_dir)
            if mode == "replace":
                kept = {note["id"] for note in notes}
                removed = [note["id"] for note in entry["notes"] if note["id"] not in kept]
                result = {"ok": True, "added": len(notes), "updated": 0, "skippedExisting": 0,
                          "replaced": len(entry["notes"]), "removedIds": removed}
                entry["notes"] = data_transfer.replace_notes(notes)
                entry["tagVocabulary"] = vocab
            else:
                merged, added, existing, updated = data_transfer.merge_notes(entry["notes"], notes)
                vocab = data_transfer.merge_vocab(entry["tagVocabulary"], vocab)
                result = {"ok": True, "added": added, "updated": updated, "skippedExisting": existing,
                          "replaced": 0, "removedIds": []}
                if not added and not updated and vocab == entry["tagVocabulary"]:
                    return result
                entry["notes"] = merged
                entry["tagVocabulary"] = vocab
            if path.exists():
                backup("notes-%s" % key, path.read_bytes())
            self._save_raw(key, entry, notes_dir)
        return result

    def delete_all_notes(self) -> dict:
        with self._notes_master_lock:
            notes_dir = self._notes_dir
            paths = list(notes_dir.glob("*.json"))

        deleted_notes = 0
        for path in paths:
            with self._lock_for_game(path.stem):
                raw = load_json_file(path, {})
                if is_newer_schema(raw, CURRENT_SCHEMA_VERSION):
                    report_newer_schema(path)
                    continue
                if isinstance(raw, dict):
                    notes = raw.get("notes")
                    if isinstance(notes, list):
                        deleted_notes += len(notes)
                try:
                    path.unlink()
                except FileNotFoundError:
                    pass

        return {"ok": True, "deletedNotes": deleted_notes}
