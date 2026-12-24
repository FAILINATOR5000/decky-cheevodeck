import asyncio
import time

import decky
from mixins._context import PluginContext
from services.friends_service import _parse_ra_utc_timestamp
from utils import is_non_ra_game, is_ra_game, norm_game_id, to_int


MY_GAMES_STALE_SECONDS = 6 * 60 * 60


class MyGamesMixin(PluginContext):
    async def my_games_list(self):
        return await asyncio.to_thread(self._my_games_list_sync)

    def _my_games_list_sync(self) -> dict:
        cfg = self.settings_store.load_config()
        ulid = str(cfg.get("activeUlid") or "").strip()
        cached = self.games_list_cache_store.load(ulid, None) if ulid else {"hit": False}
        payload = cached.get("payload") if cached.get("hit") else None
        rows = payload.get("results") if isinstance(payload, dict) else None
        if not isinstance(rows, list):
            rows = None
        cached_at = to_int(cached.get("cachedAt"), 0) if rows is not None else 0

        by_game = {}
        for row in rows or []:
            if isinstance(row, dict) and to_int(row.get("gameId"), 0) > 0:
                by_game[to_int(row["gameId"], 0)] = row

        scanned = self.multiplayer_service.my_games()
        profile = _profile_games(by_game)
        if scanned is not None:
            games = [{**game, "onDevice": True, "progress": _progress(by_game.get(game["gameId"]))} for game in scanned]
            found = {game["gameId"] for game in scanned}
            games += [{**game, "onDevice": False} for game in profile if game["gameId"] not in found]
        else:
            games = [{**game, "onDevice": True} for game in profile]
        games = [self._dress(game) for game in games]
        games.sort(key=lambda game: game["title"].lower())
        return {
            "ok": True,
            "scanned": scanned is not None,
            "cached": rows is not None,
            "stale": rows is None or int(time.time()) - cached_at > MY_GAMES_STALE_SECONDS,
            "games": games,
            "recentSystemId": self.settings_store.get_my_games_last_system_id(cfg),
            "recentGameIds": self.recent_games_store.list_ids(),
            "searchTab": self.settings_store.get_game_search_tab(cfg),
            "kindFilter": self.settings_store.get_game_kind_filter(cfg) if self.settings_store.front_end_on(cfg) else None,
        }

    async def note_game_played(self, game_id=0):
        try:
            await asyncio.to_thread(self._take_current_game, to_int(game_id, 0))
        except Exception as e:
            decky.logger.warning("current game: couldn't take game %s: %s", game_id, type(e).__name__)
        return await self._note_recent(game_id)

    async def _note_recent(self, game_id):
        try:
            await asyncio.to_thread(self.recent_games_store.note_played, to_int(game_id, 0))
        except Exception as e:
            decky.logger.warning("recent games: couldn't note game %s: %s", game_id, type(e).__name__)
        return {"ok": True}

    async def _feed_recent_games(self, ulid: str, result, shown) -> None:
        if not isinstance(result, dict):
            return
        current = norm_game_id(result.get("currentGameId"))
        if not ulid or not current or self._active_ulid() != ulid:
            return
        if current == norm_game_id(shown):
            if any(is_ra_game(game_id) for game_id in await asyncio.to_thread(self.recent_games_store.list_ids)):
                return
        await self._note_recent(current)
        if self._debug_logging:
            decky.logger.info("recent games: noted %s from the current-game check", current)

    async def save_my_games_last_system_id(self, system_id):
        return {
            "ok": True,
            "myGamesLastSystemId": self.settings_store.update_my_games_last_system_id(system_id),
        }

    async def save_game_search_tab(self, tab):
        return {
            "ok": True,
            "gameSearchTab": self.settings_store.update_game_search_tab(tab),
        }

    async def save_game_kind_filter(self, value):
        return {
            "ok": True,
            "gameKindFilter": self.settings_store.update_game_kind_filter(value),
        }

    async def game_collections_list(self):
        return await self._collections_call("list", self.game_collections_store.list_all)

    async def create_game_collection(self, name, reserved, game=None):
        return await self._collections_call("create", self.game_collections_store.create, name, reserved, game)

    async def rename_game_collection(self, collection_id, name, reserved):
        return await self._collections_call("rename", self.game_collections_store.rename, collection_id, name, reserved)

    async def delete_game_collection(self, collection_id):
        return await self._collections_call("delete", self.game_collections_store.delete, collection_id)

    async def add_game_to_collection(self, collection_id, game):
        return await self._collections_call("add", self.game_collections_store.add_game, collection_id, game)

    async def remove_game_from_collection(self, collection_id, game_id):
        return await self._collections_call("remove", self.game_collections_store.remove_game, collection_id, game_id)

    async def _collections_call(self, what, method, *args):
        try:
            return await asyncio.to_thread(self._shown_collections, method, *args)
        except Exception as e:
            decky.logger.warning("collections: %s failed: %s", what, type(e).__name__)
            return {"ok": False, "error": "saveFailed"}

    def _shown_collections(self, method, *args) -> dict:
        result = method(*args)
        if "collections" not in result:
            return result
        front_end = self.settings_store.front_end_on(self.settings_store.load_config())
        return {**result, "collections": [
            {**collection, "games": [
                self._dress(game) for game in collection["games"] if front_end or not is_non_ra_game(game["gameId"])
            ]}
            for collection in result["collections"]
        ]}

    async def refresh_my_games(self):
        cfg = self.settings_store.load_config()
        result = await self.fetch_friend_all_games_full(
            self._active_ra_user(cfg), str(cfg.get("activeUlid") or "").strip()
        )
        listing = await self.my_games_list()
        if result.get("needsSettings"):
            listing["needsSettings"] = True
        if result.get("error"):
            listing["error"] = result["error"]
        return listing

    def _active_ulid(self) -> str:
        return str(self.settings_store.load_config().get("activeUlid") or "").strip()

    async def _feed_own_games_list(self, ulid: str, result, *, exact=False) -> None:
        payload = result.get("payload") if isinstance(result, dict) else None
        if not ulid or not isinstance(payload, dict):
            return
        if exact and self.current_game_service.full_counts_from_payload(payload, payload.get("gameId")) is None:
            exact = False
        try:
            await asyncio.to_thread(self._patch_own_games_list, ulid, payload, exact)
        except Exception as e:
            decky.logger.warning("my games: couldn't patch the games list: %s", type(e).__name__)

    def _patch_own_games_list(self, ulid: str, payload: dict, exact: bool = False) -> None:
        if self._active_ulid() != ulid:
            return
        earned = None
        if not exact:
            earned = []
            for achievement in payload.get("achievements") or []:
                if not isinstance(achievement, dict):
                    continue
                soft = _parse_ra_utc_timestamp(achievement.get("dateEarned"))
                hard = _parse_ra_utc_timestamp(achievement.get("dateEarnedHardcore"))
                dated = [stamp for stamp in (soft, hard) if stamp is not None]
                earned.append((min(dated) if dated else None, hard))
        wrote = self.games_list_cache_store.patch(ulid, payload.get("gameId"), {
            "numAwarded": payload.get("numAwardedToUser"),
            "numAwardedHardcore": payload.get("numAwardedToUserHardcore"),
            "maxPossible": payload.get("numAchievements"),
            "highestAwardKind": payload.get("highestAwardKind"),
            "title": payload.get("title"),
            "consoleName": payload.get("consoleName"),
            "imageIcon": payload.get("imageIcon"),
        }, exact=exact, earned=earned)
        if wrote and self._debug_logging:
            decky.logger.info("my games: patched game %s into the games list (%s)", payload.get("gameId"),
                              "exact" if exact else "raised")


def _progress(row) -> dict | None:
    if row is None:
        return None
    return {
        "numAwarded": to_int(row.get("numAwarded"), 0),
        "maxPossible": to_int(row.get("maxPossible"), 0),
        "highestAwardKind": row.get("highestAwardKind") or None,
    }


def _profile_games(by_game: dict) -> list:
    ids_by_name = {}
    for row in by_game.values():
        console_id = to_int(row.get("consoleId"), 0)
        if console_id > 0 and row.get("consoleName"):
            ids_by_name[row["consoleName"]] = console_id
    games = []
    for game_id, row in by_game.items():
        name = str(row.get("consoleName") or "")
        games.append({
            "gameId": game_id,
            "title": str(row.get("title") or game_id),
            "systemId": to_int(row.get("consoleId"), 0) or ids_by_name.get(name, 0),
            "system": name,
            "imageIcon": str(row.get("imageIcon") or ""),
            "progress": _progress(row),
        })
    return games
