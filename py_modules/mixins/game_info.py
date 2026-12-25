import asyncio
import base64
import http.client
import os
import urllib.parse
import urllib.request

import decky

from game_art_store import SLOTS
from game_info_store import FIELDS
from mixins._context import PluginContext
from ra_client import build_user_agent
from services.game_art_service import AnimatedImageError
from services.game_hashes_service import PatchDownloadError, _PatchRedirect
from utils import is_non_ra_game, norm_game_id

STEAM_GRID_HOST = "steamgriddb.com"
STEAM_GRID_IMAGES = (".png", ".jpg", ".jpeg", ".webp", ".ico")
STEAM_GRID_TIMEOUT_SECONDS = 30


def _steam_grid_image(url):
    try:
        parts = urllib.parse.urlsplit(str(url or ""))
        host = parts.hostname or ""
    except ValueError:
        return None
    if parts.scheme != "https" or not (host == STEAM_GRID_HOST or host.endswith("." + STEAM_GRID_HOST)):
        return None
    return url if os.path.splitext(parts.path)[1].lower() in STEAM_GRID_IMAGES else None


def _fetch_steam_grid_image(url: str, ssl_context) -> bytes:
    opener = urllib.request.build_opener(
        urllib.request.HTTPSHandler(context=ssl_context), _PatchRedirect(_steam_grid_image)
    )
    request = urllib.request.Request(url, headers={"User-Agent": build_user_agent()})
    with opener.open(request, timeout=STEAM_GRID_TIMEOUT_SECONDS) as response:
        return response.read()


class GameInfoMixin(PluginContext):
    async def get_own_game_info(self, game_id=None):
        return await asyncio.to_thread(self._own_game_info, game_id)

    async def save_own_game_info(self, game_id=None, field="", text=""):
        return await asyncio.to_thread(self._save_own_game_info, game_id, field, text)

    async def set_game_picture(self, game_id=None, slot="", source="", value=""):
        if source == "steamgriddb":
            return await self._set_steam_grid_picture(game_id, slot, value)
        if source == "google":
            return await asyncio.to_thread(self._set_page_picture, game_id, slot, value)
        return await asyncio.to_thread(self._set_game_picture, game_id, slot, source, value)

    async def clear_game_picture(self, game_id=None, slot=""):
        return await asyncio.to_thread(self._clear_game_picture, game_id, slot)

    async def non_ra_pictures_held(self):
        return {"ok": True, "held": await asyncio.to_thread(self._pictures_held)}

    async def clear_non_ra_pictures(self):
        return await asyncio.to_thread(self._clear_non_ra_pictures)

    async def regroup_discs(self, game_id=None):
        return await asyncio.to_thread(self._regroup_discs, game_id)

    def _non_ra_id_now(self, game_id):
        game_id = self.non_ra_index.resolve(norm_game_id(game_id))
        return game_id if is_non_ra_game(game_id) else None

    def _own_game_info(self, game_id) -> dict:
        game_id = self._non_ra_id_now(game_id)
        if game_id is None:
            return {"ok": False}
        typed = self.game_info_store.get(game_id)
        entry = self._non_ra_entry(game_id)
        return {
            "ok": True,
            "title": typed.get("title") or entry.get("title", ""),
            "typed": typed,
            "pictures": {slot: self.game_art_store.token(game_id, slot) for slot in SLOTS},
            "discs": bool(entry.get("discs")),
            "regrouping": self.non_ra_index.is_regrouping(game_id),
        }

    def _save_own_game_info(self, game_id, field, text) -> dict:
        game_id = self._non_ra_id_now(game_id)
        if game_id is None or field not in FIELDS or not self.game_info_store.save(game_id, field, text):
            return {"ok": False}
        self._tell_game_changed(game_id)
        return self._own_game_info(game_id)

    async def _set_steam_grid_picture(self, game_id, slot, url) -> dict:
        game_id = await asyncio.to_thread(self._non_ra_id_now, game_id)
        if game_id is None or slot not in SLOTS or _steam_grid_image(url) is None:
            return {"ok": False}
        stop = self.game_art.stop_event
        try:
            async with self._image_slot():
                blob = await self.run_cdn(_fetch_steam_grid_image, url, self._ssl_ctx)
        except (OSError, ValueError, http.client.HTTPException, PatchDownloadError) as exc:
            decky.logger.warning("game art: couldn't get an image from SteamGridDB (%s)", type(exc).__name__)
            return {"ok": False, "error": "network"}
        return await asyncio.to_thread(self._keep_picture, game_id, slot, self.game_art.keep_own_blob, blob, stop)

    def _set_page_picture(self, game_id, slot, value) -> dict:
        stop = self.game_art.stop_event
        try:
            blob = base64.b64decode(str(value), validate=True)
        except ValueError:
            return {"ok": False}
        return self._keep_picture(game_id, slot, self.game_art.keep_own_blob, blob, stop)

    def _set_game_picture(self, game_id, slot, source, value) -> dict:
        if source != "file" or not str(value).startswith("/"):
            return {"ok": False}
        return self._keep_picture(game_id, slot, self.game_art.keep_own, value)

    def _keep_picture(self, game_id, slot, keep, *picture) -> dict:
        game_id = self._non_ra_id_now(game_id)
        if game_id is None or slot not in SLOTS:
            return {"ok": False}
        try:
            if not keep(game_id, slot, *picture):
                return {"ok": False}
        except AnimatedImageError:
            return {"ok": False, "error": "animated"}
        self._tell_game_changed(game_id)
        return self._own_game_info(game_id)

    def _clear_game_picture(self, game_id, slot) -> dict:
        game_id = self._non_ra_id_now(game_id)
        if game_id is None or slot not in SLOTS:
            return {"ok": False}
        if not self.non_ra_index.forget_ra_images(game_id, (slot,)) or not self._drop_pictures([game_id], (slot,)):
            return {"ok": False}
        self._tell_game_changed(game_id)
        return self._own_game_info(game_id)

    def _pictures_held(self) -> bool:
        return bool(self.game_art_store.game_ids())

    def _clear_non_ra_pictures(self) -> dict:
        if not self.non_ra_index.forget_ra_images(None, SLOTS):
            return {"ok": False, "held": self._pictures_held()}
        cleared = self._drop_pictures(self.game_art_store.game_ids(), SLOTS)
        shown = (self._shown_payload() or {}).get("gameId")
        if is_non_ra_game(shown):
            self._tell_new_images(shown)
        self._tell_images_made()
        return {"ok": cleared, "held": self._pictures_held()}

    def _drop_pictures(self, game_ids, slots) -> bool:
        try:
            for game_id in game_ids:
                self.game_art_store.drop(game_id, slots=slots)
        except OSError as exc:
            decky.logger.warning("game art: couldn't remove an image (%s)", type(exc).__name__)
            return False
        return True

    def _regroup_discs(self, game_id) -> dict:
        game_id = self._non_ra_id_now(game_id)
        if game_id is None or not self.non_ra_index.regroup(game_id):
            return {"ok": False}
        return self._own_game_info(game_id)

    def _tell_game_changed(self, game_id) -> None:
        self._tell_new_images(game_id)
        self._tell_images_made()
