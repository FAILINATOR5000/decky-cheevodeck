import asyncio
from utils import is_ra_game, norm_game_id

from mixins._context import PluginContext


class GameHashesMixin(PluginContext):

    async def get_game_hashes(self, game_id=None):
        if not is_ra_game(norm_game_id(game_id)):
            return {"results": []}
        async with self._ra_slot():
            return await self.run_ra(self._get_game_hashes_sync, game_id)

    async def download_game_patch(self, url, dest_dir):
        """Save one compatibility patch where the user pointed.

        No _ra_slot(): this fetches a file from RA's patch repo on GitHub, not
        the rate-limited API, so it's the same lane as CDN media rather than a
        slot-taking task. One user press, one file, a few kilobytes.
        """
        return await asyncio.to_thread(
            self.game_hashes_service.download_patch, url, dest_dir
        )

    async def patch_copy_defaults(self, console_id, target_name, bases):
        return await asyncio.to_thread(self.patch_service.copy_defaults, console_id, target_name, bases)

    async def patch_fetch(self, game_id, console_id, title, target_md5, target_name, patch_url):
        return await asyncio.to_thread(
            self.patch_service.fetch, game_id, console_id, title, target_md5, target_name, patch_url
        )

    async def patch_probe(self, key, file_path):
        return await asyncio.to_thread(self.patch_service.probe, key, file_path)

    async def patch_create(self, key, option_id, file_path, dest_dir, save_as, m3u=None):
        return await asyncio.to_thread(self.patch_service.create, key, option_id, file_path, dest_dir, save_as, m3u)

    async def patch_m3u_plan(self, folder, console_id, target_name, disc_set):
        return await asyncio.to_thread(self.patch_service.m3u_plan, folder, console_id, target_name, disc_set)

    async def patch_dest_state(self, folder):
        return await asyncio.to_thread(self.patch_service.dest_state, folder)

    async def patch_make_writable(self, folder):
        return await asyncio.to_thread(self.patch_service.make_writable, folder)

    async def patch_stop(self, job_id):
        return await asyncio.to_thread(self.patch_service.stop_job, job_id)

    async def patch_release(self, key):
        return await asyncio.to_thread(self.patch_service.release, key)

    async def patch_status(self):
        return await asyncio.to_thread(self.patch_service.status)

    def _get_game_hashes_sync(self, game_id):
        cfg = self.settings_store.load_config()
        web_api_key = str(cfg.get("webApiKey", "")).strip()

        if not web_api_key:
            return {
                "needsSettings": True,
                "error": "Please enter your RetroAchievements username and Web API key.",
                "results": [],
            }

        game_id_int = norm_game_id(game_id)
        if game_id_int is None:
            return {"results": []}

        return self.game_hashes_service.get_game_hashes(web_api_key, game_id_int)
