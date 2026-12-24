import asyncio
import time

import decky

from cheevo_check_systems import by_console_id
from utils import frontend_error, is_non_ra_game, is_ra_game, norm_game_id, to_int

from mixins._context import PluginContext

LIST_STALE_SECONDS = 30 * 24 * 60 * 60
LEARN_RETRY_SECONDS = 10 * 60
LEARN_EMPTY_RETRY_SECONDS = 6 * 60 * 60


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
        feed = result.pop("myGamesFeed", None)

        await self.resolve_pending_memories(result.get("currentGameId"))
        if feed:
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
        learned = []
        result = self.current_game_service.check_current_game(
            username,
            web_api_key,
            unlock_lookback_minutes,
            auto_refresh,
            account_key=account_key,
            tracked_dir=tracked_dir,
            sets_of=self.set_index.sets_for,
            learn_console=lambda console_id, game_id, why: self._learn_console_games(console_id, game_id, web_api_key,
                                                                                     why, learned),
            knows=self.set_index.knows,
        )
        result["setsLearned"] = bool(learned)
        if result.pop("unlocksPlaced", False):
            result["myGamesFeed"] = "raise"
        updated, updated_payloads = self._place_moved_sets(username, account_key, tracked_dir,
                                                           result.pop("movedSets", []))
        others, other_payloads = self._place_other_games(username, account_key, result.pop("otherGameRows", []))
        updated.extend(others)
        updated_payloads.extend(other_payloads)
        result["updatedSets"] = updated
        result["updatedPayloads"] = updated_payloads
        return result

    def _place_moved_sets(self, username, account_key, tracked_dir, moved):
        updated = []
        payloads = []
        from_rows = []
        for set_id, marker, items in moved:
            try:
                payload, before, _wrote, current = self.friends_service.place_unlocks_in_cache(username, set_id, items)
                if self.current_game_service.note_set_refreshed(account_key, tracked_dir, set_id,
                                                                marker, payload, items, before):
                    updated.append(set_id)
                    if current:
                        payloads.append(payload)
                    if before is None:
                        from_rows.append(set_id)
            except Exception as e:
                decky.logger.warning("live sets: couldn't place the unlocks of %s (%s)", set_id, type(e).__name__)
        if updated:
            decky.logger.info("live sets: placed unlocks in %s with no fetch (rows only: %s)", updated, from_rows)
        return updated, payloads

    def _place_other_games(self, username, account_key, rows):
        others = []
        payloads = []
        for game_id, marker, items in rows:
            try:
                payload, before, wrote, current = self.friends_service.place_unlocks_in_cache(username, game_id, items)
                self.current_game_service.note_other_game_placed(account_key, game_id, marker, before, items)
                if wrote:
                    others.append(game_id)
                    if current:
                        payloads.append(payload)
            except Exception as e:
                decky.logger.warning("live sets: couldn't place the unlocks of %s (%s)", game_id, type(e).__name__)
        if others:
            decky.logger.info("live sets: updated other games' saved copies %s from their unlocks", others)
        return others, payloads

    async def refresh_current_game(self, force: bool = False, mark_sets: bool = True):
        ulid = self._active_ulid()
        async with self._game_check_slot():
            result = await self.run_ra(self._refresh_current_game_sync, bool(force), bool(mark_sets))
        feed = result.pop("myGamesFeed", None)
        if self._memories_switch_pending:
            game_id = norm_game_id(((result or {}).get("payload") or {}).get("gameId"))
            await self._follow_game_switch({"currentGameId": game_id, "cachedGameId": game_id})
        if feed:
            await self._feed_own_games_list(ulid, result, exact=feed == "exact")
        for payload in result.pop("updatedPayloads", []):
            await self._feed_own_games_list(ulid, {"payload": payload})
        await self._feed_own_rich_presence(ulid, result)
        return result

    def _refresh_current_game_sync(self, force, mark_sets=True):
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
        learned = []
        running = self._running_non_ra(cfg)
        shown = None
        if running is not None:
            shown = norm_game_id(self.cache_store.load_payload()["meta"].get("gameId"))

        def learn_console(console_id, game_id, why):
            if (running is not None and why in ("subset", "list") and running not in self._promote_tried
                    and game_id != shown):
                why = "promote"
            return self._learn_console_games(console_id, game_id, web_api_key, why, learned, running)

        result = self.current_game_service.refresh_current_game(
            username,
            web_api_key,
            unlock_lookback_minutes,
            force=force,
            account_key=account_key,
            tracked_dir=self._user_scope_base(account_key) / "tracked",
            sets_of=self.set_index.sets_for,
            learn_console=learn_console,
            knows=self.set_index.knows,
            drop_vanished=self._drop_vanished_tracked,
        )
        result["setsLearned"] = bool(learned)
        full = result.pop("fullRefresh", False)
        game_changed = result.pop("gameChanged", False)
        placed = result.pop("unlocksPlaced", False)
        if full:
            result["myGamesFeed"] = "exact"
        elif placed:
            result["myGamesFeed"] = "raise"
        marked = self._mark_sets_stale(username, result.get("payload")) if full and (mark_sets or game_changed) else []
        tracked_dir = self._user_scope_base(account_key) / "tracked"
        left, left_payloads = self._place_moved_sets(username, account_key, tracked_dir, result.pop("movedSets", []))
        others, other_payloads = self._place_other_games(username, account_key, result.pop("otherGameRows", []))
        result["updatedPayloads"] = left_payloads + other_payloads
        if marked or left or others:
            result["staleSets"] = list(dict.fromkeys(marked + left + others))
        return result

    def _mark_sets_stale(self, username, payload) -> list:
        core = norm_game_id((payload or {}).get("gameId"))
        if core is None:
            return []
        marked = []
        try:
            for row in self.set_index.sets_for(core):
                if row["gameId"] != core and self.friends_service.mark_game_payload_stale(username, row["gameId"]):
                    marked.append(row["gameId"])
        except Exception as e:
            decky.logger.warning("live sets: couldn't mark the sets of %s stale (%s)", core, type(e).__name__)
        if marked:
            decky.logger.info("live sets: full refresh of %s marked %s stale", core, marked)
        return marked

    def _running_non_ra(self, cfg):
        if not self.settings_store.front_end_on(cfg):
            return None
        record = self.multiplayer_service.restore_record().get("record")
        if not record or not record["play"] or not is_non_ra_game(record["gameId"]):
            return None
        if not is_non_ra_game(self.non_ra_index.resolve(record["gameId"])):
            return None
        return (record["gameId"], record["session"])

    def _learn_console_games(self, console_id: int, game_id, web_api_key: str, why: str, learned: list,
                             running=None) -> bool:
        if console_id <= 0:
            return False
        started = time.monotonic()
        wait = LEARN_EMPTY_RETRY_SECONDS
        try:
            if why == "promote":
                if self._learn_waiting(self._promote_learns_failed, console_id):
                    return False
                self._promote_tried.add(running)
            elif why == "subset":
                if self._learn_waiting(self._learns_failed, game_id) or self.set_index.knows(game_id):
                    return False
            elif why == "list":
                if self._learn_waiting(self._list_learns_failed, console_id) or not self._list_due(console_id):
                    return False
            elif self._learn_waiting(self._unknown_learns, console_id) or console_id in learned:
                return False
            answer = self.cheevo_check_service.learn_console(console_id, web_api_key)
        except Exception as e:
            decky.logger.warning("live sets: couldn't learn console %s's games (%s)", console_id, type(e).__name__)
            answer = False
            wait = LEARN_RETRY_SECONDS
        retry_at = time.time() + wait
        if why == "unknown":
            self._unknown_learns[console_id] = retry_at
        if answer is False:
            if why == "promote":
                self._promote_learns_failed[console_id] = retry_at
            elif why == "subset":
                self._learns_failed[game_id] = retry_at
            elif why == "list":
                self._list_learns_failed[console_id] = retry_at
            return False
        decky.logger.info("live sets: learned console %s in %.1fs (%s, game %s)", console_id,
                          time.monotonic() - started, why, game_id)
        learned.append(console_id)
        if why == "promote":
            self.promotion.promote_now()
        return True

    def _learn_waiting(self, failures: dict, key) -> bool:
        retry_at = failures.get(key)
        if retry_at is None:
            return False
        if time.time() < retry_at:
            return True
        failures.pop(key, None)
        return False

    def _list_due(self, console_id: int) -> bool:
        fetched = self.set_index.list_fetched_at(console_id)
        return fetched is None or time.time() - fetched > LIST_STALE_SECONDS

    async def system_list_due(self):
        def due():
            payload = self.cache_store.load_payload().get("payload") or {}
            console_id = to_int(payload.get("consoleId"), 0)
            if console_id <= 0 or self._learn_waiting(self._list_learns_failed, console_id) or console_id in self._list_covered:
                return False
            if not self._list_due(console_id):
                return False
            self._list_covered.add(console_id)
            return True
        try:
            return {"ok": True, "due": await asyncio.to_thread(due)}
        except Exception as e:
            decky.logger.warning("live sets: couldn't tell whether a console list is due (%s)", type(e).__name__)
            return {"ok": True, "due": False}

    async def get_game_payload(self, game_id=None, force: bool = False, cache_only: bool = False):
        normalized = norm_game_id(game_id)
        if is_non_ra_game(normalized):
            return await asyncio.to_thread(self._non_ra_game_sync, normalized)
        if normalized and not is_ra_game(normalized):
            if cache_only and not force:
                return {"payload": None, "miss": True}
            return {"payload": None, "error": "Missing game id."}
        ulid = self._active_ulid()
        if cache_only and not force:
            result = await asyncio.to_thread(self._cached_game_payload_sync, game_id)
        else:
            async with self._ra_slot():
                result = await self.run_ra(self._get_game_payload_sync, game_id, bool(force))
        feed = result.pop("myGamesFeed", None)
        if feed:
            await self._feed_own_games_list(ulid, result, exact=feed == "exact")
        return result

    def _non_ra_game_sync(self, game_id):
        entry = None
        if self.settings_store.front_end_on(self.settings_store.load_config()):
            entry = self.non_ra_index.entries().get(game_id)
        if entry is None:
            return {"payload": None, "error": "This game isn't on this device anymore."}
        return {"payload": self._non_ra_payload(game_id, entry["title"], entry["systemId"])}

    def _non_ra_payload(self, game_id, title, system_id):
        system = by_console_id(system_id)
        entry = self.non_ra_index.entries().get(game_id) or {}
        return {
            **self.current_game_service.empty_game_payload(),
            "gameId": game_id,
            "title": title,
            "consoleName": system.name if system is not None else "",
            "consoleId": system_id,
            "imageIcon": None,
            "imageIngame": None,
            "imageBoxArt": None,
            "status": None,
            "tags": [text for _kind, text in entry.get("tags", ())],
        }

    def _cached_game_payload_sync(self, game_id):
        cfg = self.settings_store.load_config()
        username = self._active_ra_user(cfg)
        web_api_key = str(cfg.get("webApiKey", "")).strip()
        selected = norm_game_id(game_id)
        payload = self.friends_service.fresh_game_payload(username, selected) if username and web_api_key and selected else None
        if not payload:
            return {"payload": None, "miss": True}
        return {"payload": payload, "myGamesFeed": "raise"}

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

        selected = norm_game_id(game_id)
        if not force and selected:
            cached = self.friends_service.fresh_game_payload(username, selected)
            if cached:
                return {"payload": cached, "myGamesFeed": "raise"}
        data_at = int(time.time())
        result = self.friends_service.get_user_game_payload(web_api_key, username, game_id, True)
        complete = result.pop("complete", False)
        payload = result.get("payload")
        if selected and isinstance(payload, dict):
            self.current_game_service.note_set_fetched(self._user_dir_key(cfg), selected, payload, data_at)
            if complete:
                self._drop_vanished_tracked(selected, payload, data_at)
        if isinstance(payload, dict):
            result["myGamesFeed"] = "exact"
        return result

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

            if not is_ra_game(norm_game_id(game_id)):
                return {
                    "needsSettings": False,
                    "payload": {
                        "gameId": norm_game_id(game_id),
                        "minutes": lookback_minutes,
                        "count": 0,
                        "results": [],
                        "refreshedAt": int(time.time()),
                    },
                    "changed": True,
                }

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
