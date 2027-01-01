import asyncio
import time

import decky
import es_de_log

from cheevo_check_systems import OWN_NAMES, by_console_id, outside_ra
from es_de_library import EsDeLibrary
from non_ra_index_store import held_ids, picked_entry
from recent_games_store import newest_played
from services.current_game_service import settle_current_game
from utils import frontend_error, is_game_id, is_non_ra_game, is_ra_game, load_json_file, norm_game_id, save_json_file, to_int

from memories_capture import roms_in
from mixins._context import PluginContext

LIST_STALE_SECONDS = 30 * 24 * 60 * 60
LEARN_RETRY_SECONDS = 10 * 60
LEARN_EMPTY_RETRY_SECONDS = 6 * 60 * 60
RUNNING_GAME_WAIT_SECONDS = 2
FIRST_PAINT_WAIT_SECONDS = 0.3
ES_DE_INFO_WAIT_SECONDS = 1
CURRENT_GAME_EVENT = "cheevodeck_current_game"
GAME_IMAGES_EVENT = "cheevodeck_game_images"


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
        async with self._game_check_slot() as look:
            result = await self.run_ra(self._check_current_game_sync, look)
        feed = result.pop("myGamesFeed", None)

        await self.resolve_pending_memories(result.get("currentGameId"))
        if feed:
            await self._feed_own_games_list(ulid, result)
        for payload in result.pop("updatedPayloads", []):
            await self._feed_own_games_list(ulid, {"payload": payload})
        await self._feed_own_rich_presence(ulid, result)
        await self._feed_recent_games(ulid, result, look.get("noted", result.get("cachedGameId")))
        return result

    def _check_current_game_sync(self, look=None):
        look = {} if look is None else look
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
        settle = self._settler(cfg, look, account_key, web_api_key, learned)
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
            settle=settle,
        )
        if result.get("error"):
            settle(None, result["cachedGameId"], None)
        current = look.get("current")
        if current is not None:
            result = {
                "needsSettings": False,
                "payload": current,
                "sameGame": current["gameId"] == look["shown"],
                "changed": False,
                "currentGameId": current["gameId"],
                "cachedGameId": look["shown"],
            }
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
        async with self._game_check_slot() as look:
            result = await self.run_ra(self._refresh_current_game_sync, bool(force), bool(mark_sets), look)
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

    def _refresh_current_game_sync(self, force, mark_sets=True, look=None):
        look = {} if look is None else look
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
        settle = self._settler(cfg, look, account_key, web_api_key, learned)
        result = self.current_game_service.refresh_current_game(
            username,
            web_api_key,
            unlock_lookback_minutes,
            force=force,
            account_key=account_key,
            tracked_dir=self._user_scope_base(account_key) / "tracked",
            sets_of=self.set_index.sets_for,
            learn_console=lambda console_id, game_id, why: self._learn_console_games(console_id, game_id, web_api_key,
                                                                                     why, learned),
            knows=self.set_index.knows,
            drop_vanished=self._drop_vanished_tracked,
            settle=settle,
        )
        if result.get("error"):
            settle(None, norm_game_id(self.cache_store.load_payload()["meta"].get("gameId")), None)
        current = look.get("current")
        if current is not None:
            result = {"payload": current, "changed": current["gameId"] != look["shown"]}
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

    async def _running_game(self, wait=RUNNING_GAME_WAIT_SECONDS) -> dict:
        look = {"presses": self._presses}
        if not self.settings_store.front_end_on(self.settings_store.load_config()):
            return look
        try:
            held = await asyncio.to_thread(self.cache_store.load_current_game) or {}
            if self._running_look is None or self._running_look[0].done():
                self._running_look = (asyncio.ensure_future(asyncio.to_thread(
                    self.multiplayer_service.running_game, held.get("gameId"),
                )), time.monotonic(), self._presses)
            task, started, presses = self._running_look
            left = max(0, started + wait - time.monotonic())
            running = await asyncio.wait_for(asyncio.shield(task), left)
            if presses == look["presses"]:
                look["running"] = running
        except Exception as e:
            decky.logger.warning("current game: couldn't look for a running game (%s)", type(e).__name__)
        return look

    def _settler(self, cfg, look, account_key, web_api_key, learned):
        def settle(answer, cached_id, reported):
            try:
                return self._settle_current_game(cfg, look, account_key, web_api_key, learned, answer, cached_id, reported)
            except Exception as e:
                decky.logger.warning("current game: couldn't settle it (%s)", type(e).__name__)
                return answer
        return settle

    def _settle_current_game(self, cfg, look, account_key, web_api_key, learned, answer, cached_id, reported):
        with self.cache_store.payload_lock():
            if self._user_dir_key(self.settings_store.load_config()) != account_key:
                return answer
            presses = self._presses
            pressed = look.get("presses") != presses
            if reported is not None and not (pressed and self._last_ra_answer == (account_key, None)):
                self._last_ra_answer = (account_key, reported)
            if not pressed:
                self._left_game = None
            if not self.settings_store.front_end_on(cfg):
                return answer
            held = self.cache_store.load_current_game()
        slot, running = self._mapped_takeover(look, held, cached_id, pressed)
        shown = slot["gameId"] if slot is not None and is_non_ra_game(slot["gameId"]) else cached_id
        look.setdefault("shown", shown)
        base = self.current_game_service.base_set(running, cached_id, self.set_index.sets_for)
        look["noted"] = cached_id if is_ra_game(base) and base != answer else look["shown"]
        if self._learn_promotion(slot, running, answer, web_api_key, learned):
            slot, running = self._mapped_takeover(look, held, cached_id, pressed)
        game_id, kept = settle_current_game(slot, answer, running)
        row = None
        if kept is not None:
            same = held if slot is not None and slot["gameId"] == game_id else None
            known = same is not None and (slot["answer"] is not None or reported is None)
            row = self._current_game_row(game_id, held["answer"] if known else reported, same)
        current = self._non_ra_payload(game_id, row["title"], row["systemId"]) if row is not None else None
        if row != held:
            self._replace_current_game(account_key, held, row, presses)
            if (cached_id if game_id is None else game_id) != shown:
                self.current_game_service.forget_memories_seed()
        look["current"] = current
        return game_id

    def _mapped_takeover(self, look, held, cached_id, pressed) -> tuple:
        resolve = self.non_ra_index.resolve
        slot = None
        if held is not None:
            known = None if pressed else held["answer"]
            slot = {**held, "gameId": resolve(held["gameId"]),
                    "answer": self.current_game_service.base_set(known, cached_id, self.set_index.sets_for)}
        return slot, None if pressed else resolve(look.get("running"))

    def _current_game_row(self, game_id, answer, held=None) -> dict:
        entry = self._non_ra_entry(game_id) or held or {}
        return {"gameId": game_id, "answer": answer, "title": entry.get("title", ""),
                "systemId": entry.get("systemId", 0)}

    def _replace_current_game(self, account_key, held, row, presses) -> None:
        with self.cache_store.payload_lock():
            if (presses == self._presses and self._user_dir_key(self.settings_store.load_config()) == account_key
                    and self.cache_store.load_current_game() == held):
                self.cache_store.save_current_game(row)

    def _learn_promotion(self, slot, running, answer, web_api_key, learned) -> bool:
        game_id = running if running is not None else (slot or {}).get("gameId")
        if not is_non_ra_game(game_id) or not is_ra_game(answer):
            return False
        held = slot if slot is not None and slot["gameId"] == game_id else None
        console_id = self._current_game_row(game_id, None, held)["systemId"]
        cached = self.cache_store.load_payload().get("payload") or {}
        if cached.get("gameId") == answer and to_int(cached.get("consoleId"), 0) != console_id:
            return False
        if console_id in OWN_NAMES or (console_id, answer) in self._promote_tried or not self._may_be_new_game(answer, console_id):
            return False
        return self._learn_console_games(console_id, answer, web_api_key, "promote", learned)

    def _may_be_ra_game(self, game_id, console_id) -> bool:
        if is_ra_game(self.non_ra_index.resolve(game_id)):
            return True
        cfg = self.settings_store.load_config()
        if self.settings_store.front_end_on(cfg):
            return False
        answer = self._ra_named_last(self._user_dir_key(cfg))
        return is_ra_game(answer) and self._may_be_new_game(answer, console_id)

    def _may_be_new_game(self, answer, console_id) -> bool:
        if outside_ra(console_id):
            return False
        filed = self.set_index.row_of(answer)
        if filed is not None and to_int(filed["consoleId"], 0) != console_id:
            return False
        sets = {answer} | {row["gameId"] for row in self.set_index.sets_for(answer)}
        owned = held_ids(self.cheevo_check_store.load_results() or {})
        owned.extend(to_int(key, 0) for key in self.cheevo_check_store.load_picked())
        return not sets.intersection(owned)

    def _ra_named_last(self, account_key, held=None):
        if self._last_ra_answer is not None and self._last_ra_answer[0] == account_key:
            return self._last_ra_answer[1]
        if held is not None:
            return held["answer"]
        return norm_game_id(self.cache_store.load_payload()["meta"].get("gameId"))

    def _take_current_game(self, game_id, tell=True) -> None:
        cfg = self.settings_store.load_config()
        game_id = self.non_ra_index.resolve(game_id)
        if not self.settings_store.front_end_on(cfg) or not is_game_id(game_id):
            return
        account_key = self._user_dir_key(cfg)
        row = self._current_game_row(game_id, None) if is_non_ra_game(game_id) else None
        if row is not None and not row["systemId"]:
            return
        with self.cache_store.payload_lock():
            if self._user_dir_key(self.settings_store.load_config()) != account_key:
                return
            held = self.cache_store.load_current_game()
            last = self._ra_named_last(account_key, held)
            if row is not None:
                row["answer"] = last
            elif last != game_id:
                self._last_ra_answer = (account_key, None)
            self.cache_store.save_current_game(row)
            left = held or (self._left_game[2] if self._left_game and self._left_game[0] == account_key else None)
            saved = norm_game_id(self.cache_store.load_payload()["meta"].get("gameId"))
            self._left_game = (account_key, game_id, left) if row is None and left and saved != game_id else None
            self._presses += 1
            presses = self._presses
        if (held or {}).get("gameId") != (row or {}).get("gameId"):
            self.current_game_service.forget_memories_seed()
        if tell and (left or row) and self._active_ra_user(cfg) and str(cfg.get("webApiKey", "")).strip():
            payload = self._payload_running(None)
            if payload and presses == self._presses:
                self._emit_from_thread(CURRENT_GAME_EVENT, payload)

    def _tell_images_made(self) -> None:
        self._emit_from_thread(GAME_IMAGES_EVENT, {})

    def _games_to_picture_first(self) -> list:
        return [(self.cache_store.load_current_game() or {}).get("gameId"), *self.recent_games_store.list_ids()]

    def _tell_new_images(self, game_id) -> None:
        cfg = self.settings_store.load_config()
        presses = self._presses
        payload = self._shown_payload() or {}
        if (payload.get("gameId") == game_id and presses == self._presses
                and self._active_ra_user(cfg) and str(cfg.get("webApiKey", "")).strip()):
            self._emit_from_thread(CURRENT_GAME_EVENT, payload)

    async def note_running_game(self, appid=0):
        game_id = None
        try:
            game_id = await asyncio.to_thread(self._note_started_game, to_int(appid, 0))
            if game_id is not None:
                await self._note_recent(game_id)
        except Exception as e:
            decky.logger.warning("current game: couldn't note a started game (%s)", type(e).__name__)
        return {"ok": True, "found": game_id is not None}

    def _note_started_game(self, app_id):
        if not self.settings_store.front_end_on(self.settings_store.load_config()):
            return None
        presses = self._presses
        held = self.cache_store.load_current_game() or {}
        service = self.multiplayer_service
        game_id = service.game_of_roms(service.running_roms(app_id), held.get("gameId"))
        if game_id is None or presses != self._presses:
            return None
        self._take_current_game(game_id)
        return game_id

    async def _catch_up_with_es_de(self) -> None:
        if self._es_de_reading is None or self._es_de_reading[0].done():
            began = time.monotonic()
            front = self.settings_store.front_end_on(self.settings_store.load_config())
            work = self._note_es_de_launches if front else self._forget_es_de
            self._es_de_reading = (asyncio.ensure_future(asyncio.to_thread(work, began)), began)
        task, began = self._es_de_reading
        await asyncio.wait([task], timeout=max(0, began + FIRST_PAINT_WAIT_SECONDS - time.monotonic()))

    def _es_de_path(self):
        return self.runtime_dir / "es_de.json"

    def _forget_es_de(self, _began) -> None:
        self._es_de_read = int(time.time())
        try:
            self._es_de_path().unlink(missing_ok=True)
        except OSError as e:
            decky.logger.warning("current game: couldn't remove es_de.json (%s)", type(e).__name__)

    def _es_de_read_to(self, when) -> None:
        self._es_de_read = when
        save_json_file(self._es_de_path(), {"schemaVersion": 1, "readTo": when}, compact=True)

    def _note_es_de_launches(self, began) -> None:
        try:
            account_key, presses = self._user_dir_key(self.settings_store.load_config()), self._presses
            if not es_de_log.is_there(self.user_home):
                return
            saved, now = load_json_file(self._es_de_path(), {}), int(time.time())
            read_to = self._es_de_read or to_int(saved.get("readTo") if isinstance(saved, dict) else 0, 0)
            if not 0 < read_to <= now:
                self._es_de_read_to(now)
                return
            if not saved:
                self._es_de_read_to(read_to)
            launches = es_de_log.launches_since(self.user_home, max(read_to, newest_played(self.runtime_dir) or 0))
            if not launches:
                return
            service = self.multiplayer_service
            shown = (self.cache_store.load_current_game() or {}).get("gameId")
            games = [(when, service.game_of_roms(roms_in(arguments), shown)) for when, arguments in launches]
            last_at, last = games[-1]
            if last is None:
                self._es_de_read_to(last_at)
                return
            if last == service.running_game(shown):
                games.pop()
            for when, game_id in games:
                if presses != self._presses or account_key != self._user_dir_key(self.settings_store.load_config()):
                    return
                self._es_de_read_to(when)
                if game_id is None:
                    continue
                self._take_current_game(game_id, tell=time.monotonic() - began > FIRST_PAINT_WAIT_SECONDS)
                if self._presses > presses + 1:
                    return
                presses = self._presses
                self.recent_games_store.note_played(game_id)
        except Exception as e:
            decky.logger.warning("current game: couldn't read ES-DE's log (%s)", type(e).__name__)

    async def _first_paint_payload(self):
        await self._catch_up_with_es_de()
        look = await self._running_game(FIRST_PAINT_WAIT_SECONDS)
        return await asyncio.to_thread(self._payload_running, look.get("running"))

    def _payload_running(self, running):
        game_id = self.non_ra_index.resolve(running)
        if is_non_ra_game(game_id):
            row = self._current_game_row(game_id, None)
            if row["systemId"]:
                return self._non_ra_payload(game_id, row["title"], row["systemId"])
        cached = self.cache_store.load_payload().get("payload") or {}
        started, left = self._ra_takeover(game_id if is_ra_game(game_id) else None)
        if started is None:
            return self._shown_payload()
        if cached and (left is None or self.current_game_service.base_set(started, cached.get("gameId"), self.set_index.sets_for) == cached.get("gameId")):
            return cached
        return self._non_ra_payload(left["gameId"], left["title"], left["systemId"]) if left else self._shown_payload()

    def _ra_takeover(self, running) -> tuple:
        cfg = self.settings_store.load_config()
        if not self.settings_store.front_end_on(cfg):
            return None, None
        started, left = running, self.cache_store.load_current_game()
        if self._left_game is not None and self._left_game[0] == self._user_dir_key(cfg):
            started, left = running or self._left_game[1], left or self._left_game[2]
        if left is not None:
            left = {**left, "gameId": self.non_ra_index.resolve(left["gameId"])}
        return started, left if left is not None and is_non_ra_game(left["gameId"]) else None

    def _shown_payload(self):
        if self.settings_store.front_end_on(self.settings_store.load_config()):
            slot = self.cache_store.load_current_game()
            game_id = self.non_ra_index.resolve(slot["gameId"]) if slot is not None else None
            if is_non_ra_game(game_id):
                return self._non_ra_payload(game_id, slot["title"], slot["systemId"])
        return self.cache_store.load_payload().get("payload")

    def _learn_console_games(self, console_id: int, game_id, web_api_key: str, why: str, learned: list) -> bool:
        if console_id <= 0:
            return False
        started = time.monotonic()
        wait = LEARN_EMPTY_RETRY_SECONDS
        try:
            if why == "promote":
                if self._learn_waiting(self._promote_learns_failed, console_id):
                    return False
                self._promote_tried.add((console_id, game_id))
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
                self._promote_tried.discard((console_id, game_id))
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
            payload = self._shown_payload() or {}
            if is_non_ra_game(payload.get("gameId")):
                return False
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
        entry = {}
        if self.settings_store.front_end_on(self.settings_store.load_config()):
            entry = self._non_ra_entry(game_id)
        if not entry:
            return {"payload": None, "error": "This game isn't on this device anymore."}
        return {"payload": self._non_ra_payload(game_id, entry["title"], entry["systemId"])}

    def _non_ra_entry(self, game_id) -> dict:
        entry = self.non_ra_index.entries().get(game_id)
        if entry is not None:
            return entry
        for key, pick in self.cheevo_check_store.load_picked().items():
            if is_non_ra_game(to_int(key, 0)) and self.non_ra_index.resolve(to_int(key, 0)) == game_id:
                return picked_entry(pick)
        return {}

    def _non_ra_payload(self, game_id, title, system_id):
        system = by_console_id(system_id)
        entry = self._non_ra_entry(game_id)
        details = self.game_info_store.get(game_id)
        typed_title = details.pop("title", None)
        if "released" in details:
            details["releasedAtGranularity"] = "text"
        return {
            **self.current_game_service.empty_game_payload(),
            "gameId": game_id,
            "title": typed_title or entry.get("title") or title,
            "consoleName": system.name if system is not None else "",
            "consoleId": system_id,
            "imageIcon": self.game_art_store.token(game_id, "icon"),
            "imageIngame": self.game_art_store.token(game_id, "ingame"),
            "imageBoxArt": self.game_art_store.token(game_id, "boxart"),
            "status": None,
            "tags": [text for _kind, text in entry.get("tags", ())],
            **details,
        }

    def _dress(self, row, title_key="title"):
        game_id = row["gameId"]
        if not is_non_ra_game(game_id):
            return row
        return {
            **row,
            "imageIcon": self.game_art_store.token(game_id, "icon") or "",
            title_key: self._title_now(game_id, row[title_key]),
        }

    def _title_now(self, game_id, saved: str) -> str:
        if not is_non_ra_game(game_id):
            return saved
        entry = self.non_ra_index.entries().get(game_id) or {}
        return self.game_info_store.get(game_id).get("title") or entry.get("title") or saved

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

    async def get_es_de_info(self, game_id=None):
        try:
            asked = asyncio.get_running_loop().run_in_executor(self._es_de_pool, self._es_de_info, norm_game_id(game_id))
            return {"ok": True, "info": await asyncio.wait_for(asked, ES_DE_INFO_WAIT_SECONDS)}
        except Exception as e:
            decky.logger.warning("game info: couldn't read ES-DE's (%s)", type(e).__name__)
            return {"ok": False}

    def _es_de_info(self, game_id):
        cfg, store = self.settings_store.load_config(), self.settings_store
        if not is_game_id(game_id) or not store.get_es_de_linked(cfg) or (is_non_ra_game(game_id) and not store.front_end_on(cfg)):
            return None
        game_id = self.non_ra_index.resolve(game_id)
        paths = []
        if is_non_ra_game(game_id):
            entry = self.non_ra_index.entries().get(game_id) or {}
            paths += [item["path"] for item in entry.get("files", ())]
            if entry.get("playlist"):
                paths.append(entry["playlist"])
        for each in [game_id, *(row["gameId"] for row in self.set_index.sets_for(game_id))]:
            paths += self.multiplayer_service.files_of_game(each)
        return EsDeLibrary(store.es_de_folder(cfg, self.user_home), self.user_home).info(list(dict.fromkeys(paths)))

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
