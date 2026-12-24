import contextlib
import threading
import time

import decky

from services._tick_common import GenerationFence
from notes_store import reminder_due_at, reminder_is_due
from notifications import emit_notification, is_type_enabled
from utils import TAG_PREFIX_PATTERN


REMINDER_TICK_SECONDS = 30

REMINDER_MIN_TICK_SECONDS = 5

REMINDER_WAKE_MARGIN_SECONDS = 0.5

REMINDER_STARTUP_DELAY_SECONDS = 5.0

REMINDER_TOAST_BODY_MAX_LEN = 100

_LEADING_TAG_PATTERN = TAG_PREFIX_PATTERN


_generation_fence = GenerationFence()


class NotesReminderService:
    """Background daemon that surfaces note reminders for the current game.

    Each tick, at most REMINDER_TICK_SECONDS apart and sooner when a reminder
    comes due:
      1. Read the current game id from the cache_store payload.
      2. Load that game's notes file.
      3. For every note with a non-off reminder that is due, append it to the
         per-game unacked dict and stamp last-fired on disk.

    Reminders sit in an in-memory dict, keyed by game id, until the frontend
    calls get_pending_reminders() and then ack_reminders(). Peek-then-ack means
    a panel that crashes mid-display gets to re-read the same reminder on the
    next open instead of losing it forever.

    When reminderLastFiredAt is a long way in the past, because the Deck slept
    for hours, the reminder fires exactly once and last-fired is stamped to now
    rather than to "last plus interval". The next firing is one full interval
    after the wake-up, so there is no burst of catch-up reminders.

    Threading: the tick runs on its own OS thread, while RPC handlers calling
    in from the asyncio loop hit the unacked dict under _state_lock. NotesStore
    does its own per-game locking, so the load-and-stamp pair inside the tick
    is safe even if the user edits the same note from the modal at the same
    moment.
    """

    def __init__(self, *, notes_store, cache_store, settings_store, notifications_store=None, plugin=None):
        self._notes_store = notes_store
        self._cache_store = cache_store
        self._settings_store = settings_store

        self._notifications = notifications_store

        self._plugin = plugin

        self._thread = None
        self._stop_event = threading.Event()
        self._lifecycle_lock = threading.Lock()

        self._generation = -1

        self._debug_logging = False

        self._event_loop = None

        self._state_lock = threading.Lock()

        self._pending_by_game: dict[int, list[dict]] = {}

    def _debug_log(self, message, *args):
        if self._debug_logging:
            decky.logger.info(message, *args)

    @contextlib.contextmanager
    def _maybe_hold_switch_lock(self):
        plugin = self._plugin
        lock = getattr(plugin, "_account_switch_lock", None) if plugin is not None else None
        if lock is None:
            yield
            return
        with lock:
            yield

    def _active_account_changed(self, tick_ulid):
        try:
            cfg = self._settings_store.load_config()
        except Exception:
            return False
        current = str(cfg.get("activeUlid") or "").strip()
        return current != str(tick_ulid or "").strip()

    def set_event_loop(self, loop):
        self._event_loop = loop

    def start(self):
        with self._lifecycle_lock:
            if self._thread is not None and self._thread.is_alive():
                return

            self._stop_event.clear()
            self._generation = _generation_fence.claim()
            thread = threading.Thread(
                target=self._run_loop,
                name="notes-reminder",
                daemon=True,
            )
            self._thread = thread

        thread.start()
        decky.logger.info(
            "notes reminder: thread started (generation %d)",
            self._generation,
        )

    def stop(self):
        self._stop_event.set()
        decky.logger.info("notes reminder: stop requested")

    def _run_loop(self):
        my_generation = self._generation
        self._debug_log(
            "notes reminder: loop entered gen=%d tid=%d",
            my_generation,
            threading.get_ident(),
        )
        if self._stop_event.wait(REMINDER_STARTUP_DELAY_SECONDS):
            return

        while not self._stop_event.is_set():
            if not _generation_fence.is_live(my_generation):
                self._debug_log(
                    "notes reminder: gen=%d superseded, exiting tid=%d",
                    my_generation,
                    threading.get_ident(),
                )
                return

            delay = REMINDER_TICK_SECONDS
            try:
                delay = self._run_one_tick()
            except Exception as exc:
                decky.logger.exception(
                    "notes reminder: tick crashed: %s (%s)",
                    type(exc).__name__,
                    exc,
                )

            if self._stop_event.wait(delay):
                return

    def _run_one_tick(self):
        try:
            cfg = self._settings_store.load_config()
            self._debug_logging = self._settings_store.get_debug_logging(cfg)
            tick_ulid = str(cfg.get("activeUlid") or "").strip()
        except Exception:
            tick_ulid = ""

        self._debug_log(
            "notes reminder: tick gen=%d tid=%d",
            self._generation,
            threading.get_ident(),
        )

        early_game_id = self._read_current_game()[0]
        subsets = self._subsets_of(early_game_id)
        with self._maybe_hold_switch_lock():
            if self._active_account_changed(tick_ulid):
                self._debug_log(
                    "notes reminder: account switched mid-tick, skipping reminder fire"
                )
                return REMINDER_TICK_SECONDS

            current_game_id, current_game_title, current_game_image_icon = self._read_current_game()
            if current_game_id is None:
                return REMINDER_TICK_SECONDS

            games = [(current_game_id, current_game_title, current_game_image_icon)]
            if early_game_id == current_game_id:
                games.extend(subsets)
            now = int(time.time())

            upcoming = []
            for game_id, game_title, game_image_icon in games:
                entry = self._notes_store.load_notes_for_game(game_id)
                for note in entry.get("notes") or []:
                    if not reminder_is_due(note, now):
                        upcoming.append(note)
                        continue
                    fired = self._fire(game_id, note, now, game_title, game_image_icon)
                    if fired is not None:
                        upcoming.append(fired)

        return self._seconds_until_next_tick(upcoming)

    def _seconds_until_next_tick(self, notes):
        soonest = None
        for note in notes:
            due_at = reminder_due_at(note)
            if due_at is not None and (soonest is None or due_at < soonest):
                soonest = due_at
        if soonest is None:
            return REMINDER_TICK_SECONDS
        wait = soonest - time.time() + REMINDER_WAKE_MARGIN_SECONDS
        return min(REMINDER_TICK_SECONDS, max(REMINDER_MIN_TICK_SECONDS, wait))

    def _subsets_of(self, core_id):
        if core_id is None or self._plugin is None:
            return []
        try:
            rows = self._plugin.set_index.sets_for(core_id)
        except Exception as e:
            decky.logger.warning("notes reminder: couldn't read the sets of %s (%s)", core_id, type(e).__name__)
            return []
        return [(row["gameId"], row["title"], self._plugin.icon_service.game_icon_url(row["imageIcon"]) or None)
                for row in rows[1:]]

    def _read_current_game(self):
        try:
            wrapper = self._cache_store.load_payload() or {}
        except Exception:
            return None, None, None
        payload = wrapper.get("payload") or {}
        raw = payload.get("gameId")
        if raw in (None, "", 0):
            return None, None, None
        try:
            game_id = int(raw)
        except (TypeError, ValueError):
            return None, None, None
        title = payload.get("title")
        if not isinstance(title, str):
            title = None
        image_icon = payload.get("imageIcon")
        if not isinstance(image_icon, str) or not image_icon.strip():
            image_icon = None
        return game_id, title, image_icon

    def _fire(self, game_id, note, now_ts, game_title, game_image_icon):
        note_id = note.get("id")
        if not isinstance(note_id, str) or not note_id:
            return None

        result = self._notes_store.stamp_reminder_fired(
            game_id,
            note_id,
            now_ts,
            on_stamped=lambda stamped: self._queue_pending(game_id, stamped, now_ts),
        )
        if isinstance(result, dict) and result.get("error") in ("not_due", "not_found"):
            self._debug_log(
                "notes reminder: game=%s note=%s %s, skipped",
                game_id,
                note_id,
                result.get("error"),
            )
            return None
        if not isinstance(result, dict) or not result.get("ok"):
            decky.logger.warning(
                "notes reminder: stamp failed for game=%s note=%s result=%s",
                game_id,
                note_id,
                result,
            )
            return None

        note = result["note"]

        toast_line = self._toast_text_for_note(note)

        decky.logger.info(
            "notes reminder: fired game=%s note=%s",
            game_id,
            note_id,
        )

        if self._notifications is not None and is_type_enabled("noteReminder", self._settings_store):
            self._notifications.append({
                "type": "noteReminder",
                "kind": "actionable",
                "title": self._notification_title_for_note(note, game_title),
                "body": self._notification_body_for_note(note),
                "iconSource": "game",
                "iconGameId": int(game_id),
                "iconImageIcon": game_image_icon,
                "target": {
                    "view": "gameNotes",
                    "gameId": int(game_id),
                    "noteId": note_id,
                },
                "source": "notifications",
                "meta": {
                    "color": note.get("color") or "default",
                    "reminderLabel": self._reminder_label_for_note(note, game_title),
                },
            })
        emit_notification(
            ntype="noteReminder",
            title_key="Reminder",
            toast_line=toast_line or None,
            line_key=None if toast_line else "Reminder",
            settings_store=self._settings_store,
            event_loop=self._event_loop,
        )
        return note

    def _queue_pending(self, game_id, note, now_ts):
        item = {
            "noteId": note["id"],
            "gameId": game_id,
            "title": note.get("title") or "",
            "body": note.get("body") or "",
            "color": note.get("color") or "default",
            "firedAt": now_ts,
        }

        with self._state_lock:
            bucket = self._pending_by_game.setdefault(int(game_id), [])
            replaced = False
            for i, existing in enumerate(bucket):
                if existing.get("noteId") == item["noteId"]:
                    bucket[i] = item
                    replaced = True
                    break
            if not replaced:
                bucket.append(item)

    def _toast_text_for_note(self, note):
        title = (note.get("title") or "").strip()
        if title:
            return title

        body = (note.get("body") or "").strip()
        body = _LEADING_TAG_PATTERN.sub("", body, count=1).strip()
        if not body:
            return (note.get("tag") or "").strip()
        if len(body) <= REMINDER_TOAST_BODY_MAX_LEN:
            return body

        clipped = body[:REMINDER_TOAST_BODY_MAX_LEN]
        last_space = clipped.rfind(" ")
        if last_space > REMINDER_TOAST_BODY_MAX_LEN // 2:
            clipped = clipped[:last_space]
        return clipped.rstrip() + "\u2026"

    def _reminder_label_for_note(self, note, game_title):
        game = (game_title or "").strip()
        title = (note.get("title") or "").strip()
        if game and title:
            return "%s \u2022 %s" % (game, title)
        if game:
            return game
        if title:
            return title
        return ""

    def _notification_title_for_note(self, note, game_title):
        label = self._reminder_label_for_note(note, game_title)
        if label:
            return "Reminder: %s" % label
        return "Reminder"

    def _notification_body_for_note(self, note):
        body = (note.get("body") or "")
        body = _LEADING_TAG_PATTERN.sub("", body, count=1).strip()
        return body or (note.get("tag") or "").strip()

    def get_pending(self, game_id):
        """Return, without clearing, all unacked reminders for a game.

        An empty list if the game id is unknown or there is nothing pending.
        """
        normalised = self._normalise_game_id(game_id)
        if normalised is None:
            return []

        keys = self._buckets_of(normalised)
        found = {}
        with self._state_lock:
            for key in keys:
                for item in self._pending_by_game.get(key, ()):
                    held = found.get(item["noteId"])
                    if held is None or item["firedAt"] > held["firedAt"]:
                        found[item["noteId"]] = dict(item)
        return list(found.values())

    def _buckets_of(self, game_id) -> list:
        with self._state_lock:
            keys = list(self._pending_by_game)
        if self._plugin is None:
            return [key for key in keys if key == game_id]
        resolve = self._plugin.non_ra_index.resolve
        target = resolve(game_id)
        return [key for key in keys if resolve(key) == target]

    def ack(self, game_id, note_ids):
        """Drop the named reminders from the pending list for a game.

        Unknown ids are silently skipped. It is normal for a stale ack to
        arrive after a re-fire has already replaced the entry.
        """
        normalised = self._normalise_game_id(game_id)
        if normalised is None:
            return {"ok": False, "error": "invalid_game_id", "removed": 0}

        if not isinstance(note_ids, (list, tuple)):
            return {"ok": False, "error": "invalid_note_ids", "removed": 0}

        wanted = set()
        for raw in note_ids:
            if isinstance(raw, str) and raw:
                wanted.add(raw)

        if not wanted:
            return {"ok": True, "removed": 0}

        removed = 0
        keys = self._buckets_of(normalised)
        with self._state_lock:
            for key in keys:
                bucket = self._pending_by_game.get(key, [])
                keep = [item for item in bucket if item.get("noteId") not in wanted]
                removed += len(bucket) - len(keep)
                if keep:
                    self._pending_by_game[key] = keep
                else:
                    self._pending_by_game.pop(key, None)

        return {"ok": True, "removed": removed}

    def reset_pending(self):
        """Drop every pending reminder being held in RAM.

        Called when the account switches. _pending_by_game is the one bit of
        reminder state that never hits disk, so re-pointing the notes store
        doesn't touch it. Left alone, the daemon would keep handing the panel
        the previous account's due reminders until its next tick re-derived
        them. Clearing the dict is the whole fix; the next tick rebuilds from
        the re-pointed notes store.
        """
        with self._state_lock:
            self._pending_by_game.clear()

    def _normalise_game_id(self, raw):
        if raw in (None, "", 0):
            return None
        try:
            return int(raw)
        except (TypeError, ValueError):
            return None
