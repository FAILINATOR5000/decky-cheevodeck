import asyncio

from game_info_store import FIELDS
from mixins._context import PluginContext
from utils import is_non_ra_game, norm_game_id


class GameInfoMixin(PluginContext):
    async def get_own_game_info(self, game_id=None):
        return await asyncio.to_thread(self._own_game_info, game_id)

    async def save_own_game_info(self, game_id=None, field="", text=""):
        return await asyncio.to_thread(self._save_own_game_info, game_id, field, text)

    def _non_ra_id_now(self, game_id):
        game_id = self.non_ra_index.resolve(norm_game_id(game_id))
        return game_id if is_non_ra_game(game_id) else None

    def _own_game_info(self, game_id) -> dict:
        game_id = self._non_ra_id_now(game_id)
        if game_id is None:
            return {"ok": False}
        typed = self.game_info_store.get(game_id)
        return {
            "ok": True,
            "title": typed.get("title") or self._non_ra_entry(game_id).get("title", ""),
            "typed": typed,
        }

    def _save_own_game_info(self, game_id, field, text) -> dict:
        game_id = self._non_ra_id_now(game_id)
        if game_id is None or field not in FIELDS or not self.game_info_store.save(game_id, field, text):
            return {"ok": False}
        self._tell_game_changed(game_id)
        return self._own_game_info(game_id)

    def _tell_game_changed(self, game_id) -> None:
        self._tell_new_images(game_id)
        self._tell_images_made()
