from utils import norm_game_id

from mixins._context import PluginContext


class NotesMixin(PluginContext):

    async def save_show_reminder_ticker(self, show_reminder_ticker: bool):
        value = self.settings_store.update_show_reminder_ticker(show_reminder_ticker)

        return {
            "ok": True,
            "showReminderTicker": value,
        }

    async def save_show_notes_dot(self, show_notes_dot: bool):
        value = self.settings_store.update_show_notes_dot(show_notes_dot)

        return {
            "ok": True,
            "showNotesDot": value,
        }

    async def save_notes_header_style(self, notes_header_style: str):
        value = self.settings_store.update_notes_header_style(notes_header_style)

        return {
            "ok": True,
            "notesHeaderStyle": value,
        }

    async def save_game_notes_a_button_mode(self, game_notes_a_button_mode: str):
        value = self.settings_store.update_game_notes_a_button_mode(game_notes_a_button_mode)

        return {
            "ok": True,
            "gameNotesAButtonMode": value,
        }

    async def save_default_note_color(self, default_note_color: str = "default"):
        value = self.settings_store.update_default_note_color(default_note_color)
        return {"ok": True, "defaultNoteColor": value}

    async def load_game_notes(self, game_id=None):
        return await self._on_store(self.notes_store.load_notes_for_game, game_id)

    async def load_game_notes_reminder_dots(self, game_ids=None):
        wanted = [norm_game_id(value) for value in game_ids] if isinstance(game_ids, list) else []
        dots = {}
        for game_id in wanted[:64]:
            if game_id is not None:
                entry = await self._on_store(self.notes_store.load_notes_for_game, game_id)
                dots[str(game_id)] = bool(entry.get("pendingReminderBadge"))
        return {"ok": True, "dots": dots}

    async def create_game_note(
        self,
        game_id=None,
        title: str = "",
        body: str = "",
        tag=None,
        color: str = "default",
        reminder_mode: str = "off",
        reminder_every_minutes=None,
        reminder_every_value=None,
        reminder_every_unit=None,
    ):
        return await self._on_store(
            self.notes_store.create_note,
            game_id,
            title=title,
            body=body,
            tag=tag,
            color=color,
            reminder_mode=reminder_mode,
            reminder_every_minutes=reminder_every_minutes,
            reminder_every_value=reminder_every_value,
            reminder_every_unit=reminder_every_unit,
        )

    async def update_game_note(
        self,
        game_id=None,
        note_id: str = "",
        title: str = "",
        body: str = "",
        tag=None,
        color: str = "default",
        reminder_mode: str = "off",
        reminder_every_minutes=None,
        reminder_every_value=None,
        reminder_every_unit=None,
        reset_reminder_timer: bool = False,
    ):
        result = await self._on_store(
            self.notes_store.update_note,
            game_id,
            note_id,
            title=title,
            body=body,
            tag=tag,
            color=color,
            reminder_mode=reminder_mode,
            reminder_every_minutes=reminder_every_minutes,
            reminder_every_value=reminder_every_value,
            reminder_every_unit=reminder_every_unit,
            reset_reminder_timer=reset_reminder_timer,
        )
        if result.get("ok") and (result.get("deletedId") or result["note"]["reminderMode"] == "off"):
            await self._on_store(self.notes_reminder_service.ack, game_id, [note_id])
        return result

    async def delete_game_note(self, game_id=None, note_id: str = ""):
        result = await self._on_store(self.notes_store.delete_note, game_id, note_id)
        if result.get("ok"):
            await self._on_store(self.notes_reminder_service.ack, game_id, [note_id])
        return result

    async def reorder_game_notes(self, game_id=None, ordered_ids=None):
        if ordered_ids is None:
            ordered_ids = []
        return await self._on_store(self.notes_store.reorder_notes, game_id, ordered_ids)

    async def set_game_notes_sort_mode(self, game_id=None, mode: str = "newest"):
        return await self._on_store(self.notes_store.set_sort_mode, game_id, mode)

    async def save_game_notes_collapsed_tags(self, game_id=None, tags=None):
        if tags is None:
            tags = []
        return await self._on_store(self.notes_store.set_collapsed_tags, game_id, tags)

    async def get_pending_game_note_reminders(self, game_id=None):
        items = await self._on_store(self.notes_reminder_service.get_pending, game_id)
        return {"ok": True, "reminders": items}

    async def ack_game_note_reminders(self, game_id=None, note_ids=None):
        if note_ids is None:
            note_ids = []
        return await self._on_store(self.notes_reminder_service.ack, game_id, note_ids)

    async def clear_note_fired_dot(self, game_id=None, note_id: str = ""):
        result = await self._on_store(self.notes_store.set_show_fired_dot, game_id, note_id, False)
        await self._on_store(self.notes_reminder_service.ack, game_id, [note_id])
        return result

    async def mark_game_note_completed(self, game_id=None, note_id: str = "", completed: bool = True):
        result = await self._on_store(self.notes_store.mark_note_completed, game_id, note_id, completed)
        if completed:
            await self._on_store(self.notes_reminder_service.ack, game_id, [note_id])
        return result

    async def delete_all_notes(self):
        async with self._store_call_lock:
            result = self.notes_store.delete_all_notes()
            if result.get("ok"):
                self.notes_reminder_service.reset_pending()
        return {
            "ok": bool(result.get("ok", False)),
            "deletedNotes": int(result.get("deletedNotes", 0)),
        }
