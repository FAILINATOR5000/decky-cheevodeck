import asyncio
import os
from pathlib import Path

import cheevo_check_systems
import decky
import memories_capture
import steam_shortcuts
from services.friends_service import _parse_ra_utc_timestamp

from utils import frontend_error, norm_game_id

from mixins._context import PluginContext

SMALL_ROM_BYTES = 64 * 1024 * 1024
DISC_SUFFIXES = frozenset((".cue", ".chd", ".iso", ".gcm", ".gdi", ".cdi", ".ccd", ".rvz", ".wbfs", ".cso", ".pbp"))


class GamesAchievementsMixin(PluginContext):

    async def save_show_all_toggle_main(self, show_all_toggle_main: bool):
        value = self.settings_store.update_show_all_toggle_main(show_all_toggle_main)

        return {
            "ok": True,
            "showAllToggleMain": value,
        }

    async def save_show_retro_points(self, show_retro_points: bool):
        value = self.settings_store.update_show_retro_points(show_retro_points)

        return {
            "ok": True,
            "showRetroPoints": value,
        }

    async def save_achievement_style(self, achievement_style: str):
        value = self.settings_store.update_achievement_style(achievement_style)

        return {
            "ok": True,
            "achievementStyle": value,
        }

    async def save_main_achievement_filter(self, main_achievement_filter: str):
        value = self.settings_store.update_main_achievement_filter(main_achievement_filter)

        return {
            "ok": True,
            "mainAchievementFilter": value,
        }

    async def save_main_achievement_sort(self, main_achievement_sort: str):
        value = self.settings_store.update_main_achievement_sort(main_achievement_sort)

        return {
            "ok": True,
            "mainAchievementSort": value,
        }

    async def save_game_overview_achievement_filter(self, game_overview_achievement_filter: str):
        value = self.settings_store.update_game_overview_achievement_filter(game_overview_achievement_filter)

        return {
            "ok": True,
            "gameOverviewAchievementFilter": value,
        }

    async def save_game_overview_achievement_sort(self, game_overview_achievement_sort: str):
        value = self.settings_store.update_game_overview_achievement_sort(game_overview_achievement_sort)

        return {
            "ok": True,
            "gameOverviewAchievementSort": value,
        }

    async def save_unlock_lookback_minutes(self, unlock_lookback_minutes: int):
        value = self.settings_store.update_unlock_lookback_minutes(unlock_lookback_minutes)

        return {
            "ok": True,
            "unlockLookbackMinutes": value,
        }

    async def save_unlock_history_days(self, unlock_history_days: int):
        value = self.settings_store.update_unlock_history_days(unlock_history_days)

        return {
            "ok": True,
            "unlockHistoryDays": value,
        }

    async def save_show_all_achievements(self, show_all_achievements: bool):
        value = self.settings_store.update_show_all_achievements(show_all_achievements)

        return {
            "ok": True,
            "showAllAchievements": value,
        }

    async def save_show_a_button_mode(self, show_a_button_mode: bool):
        value = self.settings_store.update_show_a_button_mode(show_a_button_mode)

        return {
            "ok": True,
            "showAButtonMode": value,
        }

    async def save_main_achievement_action(self, main_achievement_action: str):
        value = self.settings_store.update_main_achievement_action(main_achievement_action)

        return {
            "ok": True,
            "mainAchievementAction": value,
        }

    async def save_rich_presence_expanded(self, value: bool):
        return {
            "ok": True,
            "richPresenceExpanded": self.settings_store.update_rich_presence_expanded(value),
        }

    async def check_current_game(self):
        ulid = self._active_ulid()
        async with self._game_check_slot():
            result = await self.run_ra(self._check_current_game_sync)

        await self.resolve_pending_memories(result.get("currentGameId"))
        await self._feed_own_games_list(ulid, result)
        for payload in result.pop("updatedPayloads", []):
            await self._feed_own_games_list(ulid, {"payload": payload})
        await self._feed_own_rich_presence(ulid, result)
        await self._feed_recent_games(ulid, result)
        return result

    def _check_current_game_sync(self):
        cfg = self.settings_store.load_config()
        username = self._active_ra_user(cfg)
        web_api_key = str(cfg.get("webApiKey", "")).strip()
        unlock_lookback_minutes = self.settings_store.get_unlock_lookback_minutes(cfg)
        auto_refresh = bool(cfg.get("autoRefresh", True))

        if not username or not web_api_key:
            cached = self.cache_store.load_payload()
            return {
                "needsSettings": True,
                "error": "Please enter your RetroAchievements username and Web API key.",
                "payload": cached.get("payload"),
                "sameGame": False,
                "changed": False,
                "currentGameId": None,
                "cachedGameId": None,
            }

        account_key = self._user_dir_key(cfg)
        tracked_dir = self._user_scope_base(account_key) / "tracked"
        local = self._running_file()
        seen = {}
        result = self.current_game_service.check_current_game(
            username,
            web_api_key,
            unlock_lookback_minutes,
            auto_refresh,
            account_key=account_key,
            tracked_dir=tracked_dir,
            sets_of=self.set_index.sets_for,
            profile_of=lambda user, key: self._fetch_profile(user, key, local, seen),
        )
        self._file_rich_presence(account_key, result, norm_game_id(result.get("currentGameId")), local, seen)
        updated = []
        updated_payloads = []
        for set_id, marker, items in result.pop("movedSets", []):
            try:
                payload = self.friends_service.get_user_game_payload(web_api_key, username, set_id, True).get("payload")
                if payload and self.current_game_service.note_set_refreshed(account_key, tracked_dir, set_id,
                                                                            marker, payload, items):
                    updated.append(set_id)
                    updated_payloads.append(payload)
            except Exception as e:
                decky.logger.warning("live sets: couldn't refresh %s (%s)", set_id, type(e).__name__)
        if updated:
            decky.logger.info("live sets: refreshed %s after an unlock", updated)
        result["updatedSets"] = updated
        result["updatedPayloads"] = updated_payloads
        return result

    async def refresh_current_game(self, force: bool = False):
        ulid = self._active_ulid()
        async with self._game_check_slot():
            result = await self.run_ra(self._refresh_current_game_sync, bool(force))
        if self._memories_switch_pending:
            game_id = norm_game_id(((result or {}).get("payload") or {}).get("gameId"))
            await self._follow_game_switch({"currentGameId": game_id, "cachedGameId": game_id})
        await self._feed_own_games_list(ulid, result)
        await self._feed_own_rich_presence(ulid, result)
        return result

    def _refresh_current_game_sync(self, force):
        cfg = self.settings_store.load_config()
        username = self._active_ra_user(cfg)
        web_api_key = str(cfg.get("webApiKey", "")).strip()
        unlock_lookback_minutes = self.settings_store.get_unlock_lookback_minutes(cfg)

        if not username or not web_api_key:
            cached = self.cache_store.load_payload()
            return {
                "needsSettings": True,
                "error": "Please enter your RetroAchievements username and Web API key.",
                "payload": cached.get("payload"),
                "changed": False,
            }

        account_key = self._user_dir_key(cfg)
        local = self._running_file()
        seen = {}
        result = self.current_game_service.refresh_current_game(
            username,
            web_api_key,
            unlock_lookback_minutes,
            force=force,
            account_key=account_key,
            tracked_dir=self._user_scope_base(account_key) / "tracked",
            sets_of=self.set_index.sets_for,
            learn_console=lambda console_id, game_id: self._learn_console_games(console_id, game_id, web_api_key),
            profile_of=lambda user, key: self._fetch_profile(user, key, local, seen),
        )
        self._file_rich_presence(account_key, result, norm_game_id((result.get("payload") or {}).get("gameId")),
                                 local, seen)
        return result

    def _running_file(self):
        try:
            roms = {}
            for path, started in memories_capture.running_roms(playlists=True).items():
                real = os.path.realpath(path)
                if real not in roms:
                    roms[real] = started
                elif started is not None and (roms[real] is None or started < roms[real]):
                    roms[real] = started
            if len(roms) != 1:
                return None
            real, started = next(iter(roms.items()))
            if started is None:
                return None
            owners = self.multiplayer_service.file_owners()
            if real.lower().endswith(".m3u"):
                game_id = self._game_for_playlist(real, owners)
            else:
                game_id = self._game_for_file(real, owners)
            owned = set(owners.values()) | {known for known in self._file_games.values() if known is not None}
        except Exception as e:
            decky.logger.warning("rich presence: couldn't tell which file is running (%s)", type(e).__name__)
            return None
        if game_id is None:
            return None
        return {"gameId": game_id, "startedAt": started, "owned": owned}

    @staticmethod
    def _game_for_playlist(real: str, owners: dict):
        for disc in steam_shortcuts.expand_playlist(real):
            if "\0" in disc:
                continue
            found = owners.get(os.path.realpath(disc))
            if found is not None:
                return found
        return None

    def _game_for_file(self, real: str, owners: dict):
        if real in owners:
            return owners[real]
        try:
            st = os.stat(real)
        except OSError:
            return None
        key = (real, st.st_mtime_ns, st.st_size)
        if key in self._file_games:
            return self._file_games[key]
        known, game_id = self._hash_running_file(real, st.st_size)
        if known:
            self._file_games[key] = game_id
        return game_id

    def _hash_running_file(self, real: str, size: int):
        systems = cheevo_check_systems.by_extension(Path(real).suffix)
        if len(systems) != 1 or size > SMALL_ROM_BYTES or DISC_SUFFIXES & set(systems[0].extensions):
            return True, None
        console_id = systems[0].console_id
        digest = self.cheevo_check_service.hash_rom_for_room(real, console_id)
        if not digest:
            return False, None
        console = ((self.cheevo_check_store.load_ra_data() or {}).get("consoles") or {}).get(str(console_id))
        if not isinstance(console, dict) or not isinstance(console.get("hashes"), dict):
            return False, None
        return True, norm_game_id(console["hashes"].get(digest))

    def _fetch_profile(self, username: str, web_api_key: str, local, seen: dict):
        try:
            dated = local is not None and len(self.set_index.sets_for(local["gameId"])) > 1
        except Exception as e:
            decky.logger.warning("rich presence: couldn't read the sets of %s (%s)", local["gameId"], type(e).__name__)
            dated = False
        if dated:
            profile = self.ra.get_user_summary(username, web_api_key)
        else:
            profile = self.ra.get_user_profile(username, web_api_key)
        seen["profile"] = profile
        return profile

    def _file_rich_presence(self, account_key: str, result: dict, base_id, local, seen: dict) -> None:
        if base_id is None or "richPresence" not in result:
            return
        try:
            ids = [row["gameId"] for row in self.set_index.sets_for(base_id)]
            if len(ids) < 2:
                return
            live = [local["gameId"]] if local is not None and local["gameId"] in ids else []
            message = result.get("richPresence")
            profile = seen.get("profile") if isinstance(seen.get("profile"), dict) else {}
            at = _parse_ra_utc_timestamp(profile.get("RichPresenceMsgDate"))
            if live and message and at is not None and at > local["startedAt"] \
                    and self._reported_by_this_file(profile, ids, local):
                self.rich_presence_store.remember(account_key, live[0], message, at)
            result["liveSets"] = live
            result["setPresence"] = self.rich_presence_store.messages(account_key, ids)
        except Exception as e:
            decky.logger.warning("rich presence: couldn't file the running set's line (%s)", type(e).__name__)

    @staticmethod
    def _reported_by_this_file(profile: dict, ids: list, local: dict) -> bool:
        reported = norm_game_id(profile.get("LastGameID", profile.get("lastGameId")))
        if reported is None or reported not in ids:
            return False
        if reported in (ids[0], local["gameId"]):
            return True
        return local["gameId"] == ids[0] and reported not in local["owned"]

    def _learn_console_games(self, console_id: int, game_id: int, web_api_key: str) -> bool:
        if console_id <= 0 or game_id in self._learns_failed:
            return False
        saved = ((self.cheevo_check_store.load_ra_data() or {}).get("consoles") or {}).get(str(console_id))
        if isinstance(saved, dict) and str(game_id) in (saved.get("games") or {}):
            return False
        try:
            learned = self.cheevo_check_service.learn_console(console_id, web_api_key)
        except Exception as e:
            decky.logger.warning("live sets: couldn't learn console %s's games (%s)", console_id, type(e).__name__)
            learned = False
        if learned is False:
            self._learns_failed.add(game_id)
        elif learned:
            decky.logger.info("live sets: learned console %s for subset %s", console_id, game_id)
        return bool(learned)

    async def get_game_payload(self, game_id=None, force: bool = False):
        ulid = self._active_ulid()
        async with self._ra_slot():
            result = await self.run_ra(self._get_game_payload_sync, game_id, bool(force))
        await self._feed_own_games_list(ulid, result)
        return result

    def _get_game_payload_sync(self, game_id, force=False):
        cfg = self.settings_store.load_config()
        username = self._active_ra_user(cfg)
        web_api_key = str(cfg.get("webApiKey", "")).strip()

        if not username or not web_api_key:
            return {
                "needsSettings": True,
                "error": "Please enter your RetroAchievements username and Web API key.",
                "payload": None,
            }

        return self.friends_service.get_user_game_payload(web_api_key, username, game_id, force)

    async def get_game_sets(self, game_id=None, base_id=None):
        rows = await asyncio.to_thread(self.set_index.sets_for, game_id, base_id)
        return {
            "ok": True,
            "sets": [{**row, "imageIcon": self.icon_service.game_icon_url(row["imageIcon"]) or ""} for row in rows],
        }

    async def clear_current_game(self):
        return self.current_game_service.clear_current_game()

    async def get_recent_unlock_history(self, game_id=None):
        cfg = self.settings_store.ensure_display_settings(self.settings_store.load_config())
        web_api_key = str(cfg.get("webApiKey", "")).strip()
        username = self._active_ra_user(cfg)
        if not web_api_key or not username:
            return {
                "needsSettings": True,
                "error": "Please enter your RetroAchievements username and Web API key.",
                "payload": None,
                "changed": False,
            }

        try:
            history_days = self.settings_store.get_unlock_history_days(cfg)
            if history_days == -1:
                lookback_minutes = 99999999
            else:
                lookback_minutes = history_days * 24 * 60

            async with self._ra_slot():
                payload = await self.run_ra(
                    self.current_game_service.get_recent_unlock_history,
                    username,
                    web_api_key,
                    game_id,
                    minutes=lookback_minutes,
                )
            return {
                "needsSettings": False,
                "payload": payload,
                "changed": True,
            }
        except Exception as e:
            return {
                "needsSettings": False,
                "error": frontend_error("Couldn't load your recent unlocks right now.", e),
                "payload": None,
                "changed": False,
            }
