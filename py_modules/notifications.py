from pathlib import Path

import asyncio
import threading
import time
from collections import deque

import decky

from utils import (
    NewerSchemaFile,
    ensure_dir,
    is_newer_schema,
    load_json_file,
    refuse_newer_file,
    report_newer_schema,
    save_json_file,
    to_int,
)


NOTIFICATION_EVENT = "cheevodeck_notification"

NOTIFICATIONS_FILENAME = "notifications.json"

_in_game_mode = None

NOTIFICATIONS_ARCHIVE_FILENAME = "notifications_archive.json"

MAX_ARCHIVED_NOTIFICATIONS = 2000

MAX_NOTIFICATIONS = 500

CURRENT_SCHEMA_VERSION = 1


NOTIFICATION_TYPES = {
    "noteReminder":   {"enabled_key": "notifyNoteReminderEnabled",   "enabled_default": True,
                       "toast_key":   "notifyNoteReminderToast",     "toast_default":   True,   "advanced": False},
    "trackedSet":     {"enabled_key": "notifyTrackedSetEnabled",     "enabled_default": True,
                       "toast_key":   "notifyTrackedSetToast",       "toast_default":   True,   "advanced": False},
    "commentTracker": {"enabled_key": "notifyCommentTrackerEnabled", "enabled_default": True,
                       "toast_key":   "notifyCommentTrackerToast",   "toast_default":   True,   "advanced": False},
    "wall":           {"enabled_key": "notifyWallEnabled",           "enabled_default": True,
                       "toast_key":   "notifyWallToast",             "toast_default":   True,   "advanced": False},
    "system":         {"enabled_key": "notifySystemEnabled",         "enabled_default": True,
                       "toast_key":   "notifySystemToast",           "toast_default":   True,   "advanced": False},
    "tracked":        {"enabled_key": "notifyTrackedEnabled",        "enabled_default": False,
                       "toast_key":   "notifyTrackedToast",          "toast_default":   False,  "advanced": False},
    "social":         {"enabled_key": "notifySocialUnlockEnabled",   "enabled_default": False,
                       "toast_key":   "notifySocialUnlockToast",     "toast_default":   False,  "advanced": False},
    "nearYou":        {"enabled_key": "notifyNearYouEnabled",        "enabled_default": False,
                       "toast_key":   "notifyNearYouToast",          "toast_default":   False,  "advanced": False},
    "milestones":     {"enabled_key": "notifyMilestoneEnabled",      "enabled_default": False,
                       "toast_key":   "notifyMilestoneToast",        "toast_default":   False,  "advanced": False},
    "debug":          {"enabled_key": "notifyDebugEnabled",          "enabled_default": False,
                       "toast_key":   "notifyDebugToast",            "toast_default":   False,  "advanced": True},
}


def is_type_enabled(ntype: str, settings_store, cfg=None) -> bool:
    spec = NOTIFICATION_TYPES.get(ntype)
    if spec is None:
        return False
    try:
        if cfg is None:
            cfg = settings_store.load_config()
        return bool(cfg.get(spec["enabled_key"], spec["enabled_default"]))
    except Exception:
        return False


def is_type_toast(ntype: str, settings_store, cfg=None) -> bool:
    spec = NOTIFICATION_TYPES.get(ntype)
    if spec is None:
        return False
    try:
        if cfg is None:
            cfg = settings_store.load_config()
        return bool(cfg.get(spec["toast_key"], spec["toast_default"]))
    except Exception:
        return False


def set_game_mode_check(check) -> None:
    global _in_game_mode
    _in_game_mode = check


def emit_notification(
    *,
    ntype: str,
    settings_store,
    event_loop,
    title_key=None,
    line_key=None,
    template_vars=None,
    toast_title=None,
    toast_line=None,
    force_toast=False,
    after_press=False,
    at_startup=False,
    dnd_exempt=False,
    page=None,
) -> None:
    spec = NOTIFICATION_TYPES.get(ntype)
    if spec is None or event_loop is None:
        return
    try:
        cfg = settings_store.load_config()
        show_toast = force_toast or bool(cfg.get(spec["toast_key"], spec["toast_default"]))
    except Exception:
        if not force_toast:
            return
        cfg = {}
        show_toast = True

    if (
        not force_toast
        and not dnd_exempt
        and cfg.get("doNotDisturb", False)
        and cfg.get("doNotDisturbDisablesToast", True)
        and ntype != "noteReminder"
    ):
        show_toast = False

    if show_toast and not force_toast and _in_game_mode is not None and not _in_game_mode():
        show_toast = False

    payload = {"type": ntype, "toast": show_toast}
    if after_press:
        payload["afterPress"] = True
    if at_startup:
        payload["atStartup"] = True
    if page is not None:
        payload["page"] = page
    if title_key is not None:
        payload["titleKey"] = title_key
    if line_key is not None:
        payload["lineKey"] = line_key
    if template_vars:
        payload["vars"] = template_vars
    if toast_title is not None:
        payload["title"] = toast_title
    if toast_line is not None:
        payload["body"] = toast_line
    try:
        asyncio.run_coroutine_threadsafe(
            decky.emit(NOTIFICATION_EVENT, payload),
            event_loop,
        )
    except Exception as exc:
        decky.logger.warning(
            "notifications: event emit failed: %s (%s)",
            type(exc).__name__,
            exc,
        )


def push_debug_notification(*, store, settings_store, event_loop, title, body, toast_body=None):
    try:
        cfg = settings_store.load_config()
    except Exception:
        return

    row_enabled = is_type_enabled("debug", settings_store, cfg)
    toast_enabled = is_type_toast("debug", settings_store, cfg)
    if not row_enabled and not toast_enabled:
        return

    if store is not None and row_enabled:
        store.append({
            "type": "debug",
            "kind": "info",
            "iconSource": "none",
            "title": title,
            "body": body,
            "source": "notifications",
        })
    emit_notification(
        ntype="debug",
        toast_title=title,
        toast_line=toast_body if toast_body is not None else body,
        settings_store=settings_store,
        event_loop=event_loop,
    )


def _newer_file_still_there(path: Path) -> bool:
    try:
        refuse_newer_file(path, CURRENT_SCHEMA_VERSION)
    except NewerSchemaFile:
        return True
    return False


def _has_pass(items, card: dict) -> bool:
    meta = card.get("meta")
    wanted = meta.get("pass") if isinstance(meta, dict) else None
    if not wanted:
        return False
    for item in items:
        held = item.get("meta")
        if item.get("type") == "system" and isinstance(held, dict) and held.get("pass") == wanted:
            return True
    return False


class NotificationsStore:
    """The notification list and a single last-seen timestamp.

    Passive on purpose: no tick loop, no RA calls, no _ra_semaphore. The things
    that detect events are the services, and they append from their own OS
    threads while the store just records. The frontend reads a snapshot when
    the modal opens and bumps last-seen when it closes.

    Threading: one lock guards the in-memory deque, the last-seen value, and
    the on-disk write together. threading.Lock rather than asyncio.Lock, for
    the same reason the notes and tracked-sets stores use one: appends arrive
    from producer threads while reads come off the asyncio side, and the two
    have to serialize cleanly against each other.

    In memory rather than load-modify-save per call, unlike the other stores,
    because appends are frequent and tiny and re-reading the whole file on
    every one would be wasteful. The list lives in a deque, persists on each
    mutation, and loads once at construction, before any producer thread is
    running, so that load is single-threaded.
    """

    def __init__(self, *, base_dir: Path):
        self._path = base_dir / NOTIFICATIONS_FILENAME
        self._lock = threading.Lock()
        self._items = deque(maxlen=MAX_NOTIFICATIONS)
        self._last_seen = 0
        self._counter = 0
        self._newer_file = False
        self._load_from_disk()

    def repoint(self, base_dir: Path) -> None:
        with self._lock:
            self._path = base_dir / NOTIFICATIONS_FILENAME
            ensure_dir(self._path.parent)
            self._items = deque(maxlen=MAX_NOTIFICATIONS)
            self._last_seen = 0
            self._counter = 0
            self._newer_file = False
            self._load_from_disk()

    def get_payload(self) -> dict:
        with self._lock:
            items = list(self._items)
            last_seen = self._last_seen
            if self._newer_file:
                report_newer_schema(self._path)
        items.reverse()
        return {"notifications": items, "lastSeenAt": last_seen}

    def append(self, notification: dict) -> dict:
        with self._lock:
            self._counter += 1
            notification = dict(notification)
            notification["id"] = "n%08d" % self._counter
            notification.setdefault("createdAt", int(time.time()))

            self._items.append(notification)
            self._persist_locked()
            return dict(notification)

    def append_to(self, base_dir: Path, card: dict):
        path = base_dir / NOTIFICATIONS_FILENAME
        with self._lock:
            if path == self._path:
                if self._refusing_locked() or _has_pass(self._items, card):
                    return None
                self._counter += 1
                notification = dict(card)
                notification["id"] = "n%08d" % self._counter
                notification.setdefault("createdAt", int(time.time()))
                self._items.append(notification)
                self._persist_locked()
                return "active"
            raw = load_json_file(path, {})
            if is_newer_schema(raw, CURRENT_SCHEMA_VERSION):
                return None
            if not isinstance(raw, dict) or to_int(raw.get("schemaVersion", 0), 0) != CURRENT_SCHEMA_VERSION:
                raw = {}
            stored = raw.get("notifications", [])
            items = [item for item in stored if isinstance(item, dict)] if isinstance(stored, list) else []
            if _has_pass(items, card):
                return None
            counter = to_int(raw.get("counter", 0), 0)
            for item in items:
                raw_id = str(item.get("id") or "")
                if raw_id.startswith("n") and raw_id[1:].isdigit():
                    counter = max(counter, int(raw_id[1:]))
            notification = dict(card)
            notification["id"] = "n%08d" % (counter + 1)
            notification.setdefault("createdAt", int(time.time()))
            items.append(notification)
            data = {
                "schemaVersion": CURRENT_SCHEMA_VERSION,
                "notifications": items[-MAX_NOTIFICATIONS:],
                "lastSeenAt": to_int(raw.get("lastSeenAt", 0), 0),
                "counter": counter + 1,
            }
            try:
                save_json_file(path, data, compact=True)
            except Exception as exc:
                decky.logger.warning(
                    "notifications: append to another account failed: %s (%s)", type(exc).__name__, exc,
                )
                return None
            return "file"

    def mark_seen(self) -> int:
        with self._lock:
            now = int(time.time())
            newest = self._items[-1]["createdAt"] if self._items else 0
            self._last_seen = max(self._last_seen, now, newest)
            self._persist_locked()
            return self._last_seen

    def clear_all(self) -> None:
        with self._lock:
            self._items.clear()
            self._last_seen = int(time.time())
            self._persist_locked()

    def _refusing_locked(self) -> bool:
        if self._newer_file and not _newer_file_still_there(self._path):
            self._newer_file = False
        return self._newer_file

    def _persist_locked(self) -> None:
        data = {
            "schemaVersion": CURRENT_SCHEMA_VERSION,
            "notifications": list(self._items),
            "lastSeenAt": self._last_seen,
            "counter": self._counter,
        }
        if self._refusing_locked():
            return
        try:
            save_json_file(self._path, data, compact=True)
        except Exception as exc:
            decky.logger.warning(
                "notifications: persist failed: %s (%s)",
                type(exc).__name__,
                exc,
            )

    def _load_from_disk(self) -> None:
        raw = load_json_file(self._path, {})
        if not isinstance(raw, dict):
            return
        if is_newer_schema(raw, CURRENT_SCHEMA_VERSION):
            self._newer_file = True
            return
        if to_int(raw.get("schemaVersion", 0), 0) != CURRENT_SCHEMA_VERSION:
            return

        stored = raw.get("notifications", [])
        if isinstance(stored, list):
            clean = [item for item in stored if isinstance(item, dict)]
            self._items = deque(clean, maxlen=MAX_NOTIFICATIONS)

        self._last_seen = to_int(raw.get("lastSeenAt", 0), 0)

        self._counter = to_int(raw.get("counter", 0), 0)
        highest = 0
        for item in self._items:
            raw_id = str(item.get("id") or "")
            if raw_id.startswith("n") and raw_id[1:].isdigit():
                highest = max(highest, int(raw_id[1:]))
        self._counter = max(self._counter, highest)


class NotificationsArchiveStore:
    """The per-account archive of starred notifications.

    Sibling to NotificationsStore, kept as its own store because the two keep
    things for opposite reasons: the notifications list rotates, as a deque
    that drops the oldest past 500, while the archive is a user-curated
    keep-pile that never drops on its own and is capped by refusal instead, at
    2000.

    Each archived record is a full standalone copy of the notification the user
    starred, plus an `archivedAt` stamp. A copy rather than a reference, so it
    survives the original aging out of the rotating list. The frontend hands
    over the whole notification dict on archive; nothing here reaches back into
    the notifications deque to find it, so an item can be kept even when it is
    on the verge of dropping out of the main list.

    Threading mirrors NotificationsStore: one threading.Lock guards the list
    and the on-disk write, since archive and unarchive calls arrive off the
    asyncio side while the file write happens under the same lock.
    """

    def __init__(self, *, base_dir: Path):
        self._path = base_dir / NOTIFICATIONS_ARCHIVE_FILENAME
        self._lock = threading.Lock()
        self._items = []
        self._newer_file = False
        self._load_from_disk()

    def repoint(self, base_dir: Path) -> None:
        with self._lock:
            self._path = base_dir / NOTIFICATIONS_ARCHIVE_FILENAME
            ensure_dir(self._path.parent)
            self._items = []
            self._newer_file = False
            self._load_from_disk()

    def get_payload(self) -> dict:
        with self._lock:
            if self._newer_file:
                report_newer_schema(self._path)
            return {"archived": list(self._items)}

    def archive(self, notification: dict) -> dict:
        if not isinstance(notification, dict):
            return {"ok": False, "error": "invalid"}
        notif_id = str(notification.get("id") or "").strip()
        if not notif_id:
            return {"ok": False, "error": "invalid"}

        with self._lock:
            if self._refusing_locked():
                return {"ok": False, "error": "newer_schema"}
            for existing in self._items:
                if str(existing.get("id")) == notif_id:
                    return {"ok": True, "archived": dict(existing)}
            if len(self._items) >= MAX_ARCHIVED_NOTIFICATIONS:
                return {"ok": False, "error": "archive_full"}

            record = dict(notification)
            record["id"] = notif_id
            record["archivedAt"] = int(time.time())
            self._items.append(record)
            self._persist_locked()
            return {"ok": True, "archived": dict(record)}

    def unarchive(self, notification_id: str) -> dict:
        notif_id = str(notification_id or "").strip()
        if not notif_id:
            return {"ok": False, "error": "invalid"}
        with self._lock:
            if self._refusing_locked():
                return {"ok": False, "error": "newer_schema"}
            before = len(self._items)
            self._items = [item for item in self._items if str(item.get("id")) != notif_id]
            if len(self._items) != before:
                self._persist_locked()
            return {"ok": True}

    def clear(self) -> None:
        with self._lock:
            self._items = []
            self._persist_locked()

    def _refusing_locked(self) -> bool:
        if self._newer_file and not _newer_file_still_there(self._path):
            self._newer_file = False
        return self._newer_file

    def _persist_locked(self) -> None:
        data = {
            "schemaVersion": CURRENT_SCHEMA_VERSION,
            "archived": list(self._items),
        }
        if self._refusing_locked():
            return
        try:
            save_json_file(self._path, data, compact=True)
        except Exception as exc:
            decky.logger.warning(
                "notifications archive: persist failed: %s (%s)",
                type(exc).__name__,
                exc,
            )

    def _load_from_disk(self) -> None:
        raw = load_json_file(self._path, {})
        if not isinstance(raw, dict):
            return
        if is_newer_schema(raw, CURRENT_SCHEMA_VERSION):
            self._newer_file = True
            return
        if to_int(raw.get("schemaVersion", 0), 0) != CURRENT_SCHEMA_VERSION:
            return
        stored = raw.get("archived", [])
        if isinstance(stored, list):
            clean = [
                item for item in stored
                if isinstance(item, dict) and str(item.get("id") or "").strip()
            ]
            self._items = clean[:MAX_ARCHIVED_NOTIFICATIONS]
