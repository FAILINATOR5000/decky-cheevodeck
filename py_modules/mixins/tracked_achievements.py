import asyncio

import decky

from utils import is_ra_game, norm_game_id

from mixins._context import PluginContext


class TrackedAchievementsMixin(PluginContext):

    async def save_show_tracked_notes_main(self, show_tracked_notes_main: bool):
        value = self.settings_store.update_show_tracked_notes_main(show_tracked_notes_main)

        return {
            "ok": True,
            "showTrackedNotesMain": value,
        }

    async def save_tracked_color(self, tracked_color: str):
        value = self.settings_store.update_tracked_color(tracked_color)

        return {
            "ok": True,
            "trackedColor": value,
        }

    async def save_tracked_header_style(self, tracked_header_style: str):
        value = self.settings_store.update_tracked_header_style(tracked_header_style)

        return {
            "ok": True,
            "trackedHeaderStyle": value,
        }

    async def save_show_a_button_mode_tracked(self, show_a_button_mode_tracked: bool):
        value = self.settings_store.update_show_a_button_mode_tracked(show_a_button_mode_tracked)

        return {
            "ok": True,
            "showAButtonModeTracked": value,
        }

    async def save_tracked_achievement_action(self, tracked_achievement_action: str):
        value = self.settings_store.update_tracked_achievement_action(tracked_achievement_action)

        return {
            "ok": True,
            "trackedAchievementAction": value,
        }

    async def get_tracked_achievements(self, game_id=None):
        game_id_int = norm_game_id(game_id)
        tracked = self.settings_store.load_tracked_for_game(game_id_int if is_ra_game(game_id_int) else None)
        return {
            "gameId": game_id_int,
            "viewOpen": bool(tracked.get("viewOpen", False)),
            "achievementIds": list(tracked.get("achievementIds", [])),
            "notes": dict(tracked.get("notes", {}) or {}),
            "notesColor": dict(tracked.get("notesColor", {}) or {}),
            "sort": str(tracked.get("sort", "upNext")),
            "collapsedTags": list(tracked.get("collapsedTags", [])),
        }

    async def toggle_tracked_achievement(self, game_id=None, achievement_id=None,
                                         title=None, console_name=None, image_icon=None):
        return self.settings_store.toggle_tracked_achievement(
            game_id, achievement_id,
            title=title,
            console_name=console_name,
            image_icon=image_icon,
        )

    async def bulk_toggle_tracked(self, game_id=None, achievement_ids=None, action="track",
                                  title=None, console_name=None, image_icon=None):
        return self.settings_store.bulk_toggle_tracked(
            game_id,
            achievement_ids or [],
            action,
            title=title,
            console_name=console_name,
            image_icon=image_icon,
        )

    async def save_tracked_note(self, game_id=None, achievement_id=None, note: str = "", color: str | None = None):
        return self.settings_store.save_tracked_note(game_id, achievement_id, note, color=color)

    async def bulk_tag_tracked(self, game_id=None, achievement_ids=None, tag: str = ""):
        return self.settings_store.bulk_tag_tracked(game_id, achievement_ids or [], tag)

    async def save_tracked_sort_for_game(self, game_id=None, sort: str = "upNext"):
        return self.settings_store.save_tracked_sort_for_game(game_id, sort)

    async def save_tracked_collapsed_tags(self, game_id=None, tags=None):
        return self.settings_store.save_tracked_collapsed_tags(game_id, tags or [])

    async def clear_tracked_achievements(self, game_id=None):
        game_id_int = norm_game_id(game_id)
        cleared = self.settings_store.clear_tracked_for_game(game_id_int)
        total = await asyncio.to_thread(self.settings_store.get_total_tracked_count)
        return {
            "ok": bool(cleared.get("ok", False)),
            "gameId": game_id_int,
            "cleared": int(cleared.get("cleared", 0)),
            "totalTrackedCount": total,
        }

    async def clear_all_tracked_achievements(self):
        cleared = self.settings_store.clear_all_tracked()
        return {
            "ok": bool(cleared.get("ok", False)),
            "cleared": int(cleared.get("cleared", 0)),
            "totalTrackedCount": 0,
        }

    async def get_total_tracked_count(self):
        total = await asyncio.to_thread(self.settings_store.get_total_tracked_count)
        return {
            "ok": True,
            "totalTrackedCount": total,
        }

    async def get_all_tracked_games(self):
        games = await asyncio.to_thread(self.settings_store.get_all_tracked_games)
        return {
            "ok": True,
            "games": games,
        }

    async def get_recent_tags_for_game(self, game_id=None):
        if not is_ra_game(norm_game_id(game_id)):
            return {"ok": True, "recentTags": [], "tagVocabulary": []}
        tags = self.settings_store.get_recent_tags_for_game(game_id)
        tracked = self.settings_store.load_tracked_for_game(game_id)
        return {
            "ok": True,
            "recentTags": tags,
            "tagVocabulary": list(tracked.get("tagVocabulary", []) or []),
        }

    def _drop_vanished_tracked(self, game_id, payload, fetched_at):
        live_ids = set()
        for achievement in payload.get("achievements") or []:
            ach_id = norm_game_id(achievement.get("id"))
            if ach_id is not None:
                live_ids.add(ach_id)
        cfg = self.settings_store.load_config()
        active = self._user_dir_key(cfg)
        dropped = set()
        for record in self.settings_store.normalize_user_records(cfg):
            ulid = record["ulid"]
            if not self._is_safe_user_dir_key(ulid):
                continue
            base = self._user_scope_base(ulid)
            if base.is_symlink() or not base.is_dir():
                continue
            try:
                gone = self.settings_store.drop_vanished_tracked(game_id, live_ids, tracked_dir=base / "tracked",
                                                                 fetched_at=fetched_at)
            except Exception as e:
                decky.logger.warning("tracked: couldn't check game %s for removed achievements (%s)",
                                     game_id, type(e).__name__)
                continue
            if not gone:
                continue
            dropped.update(gone)
            if ulid == active:
                self._emit_from_thread("cheevodeck_data_imported", {"kind": "tracked", "gameId": game_id})
        if dropped:
            decky.logger.info("tracked: dropped %d achievement(s) RetroAchievements removed from game %s",
                              len(dropped), game_id)
