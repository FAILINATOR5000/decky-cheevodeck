import asyncio
import urllib.error

import decky
import retroarch_menu_hotkey as menu_hotkey
import retroarch_quit_hotkey as quit_hotkey
from mixins._context import PluginContext
from non_ra_index_store import picked_entry
from utils import is_game_id, is_non_ra_game, is_ra_game, to_int


class MultiplayerMixin(PluginContext):

    async def multiplayer_set_visible(self, visible: bool = False, entry: bool = False):
        return await self.multiplayer_service.set_visible(bool(visible), bool(entry))

    async def multiplayer_discover(self):
        return await self.multiplayer_service.discover()

    async def multiplayer_rooms_page(self, page=None, seek: bool = False):
        return await self.multiplayer_service.rooms_page(page if isinstance(page, dict) else {}, bool(seek))

    async def multiplayer_lookup(self, address: str = ""):
        return await self.multiplayer_service.lookup(str(address or "").strip())

    async def multiplayer_games(self):
        return await asyncio.to_thread(self._dressed_games, self.multiplayer_service.games)

    async def multiplayer_installed_cores(self):
        return {"ok": True, "cores": await asyncio.to_thread(self.multiplayer_service.installed_cores)}

    async def multiplayer_cores(self, mode: str = "", game_id: int = 0, room_id: str = ""):
        return await asyncio.to_thread(
            self.multiplayer_service.cores, str(mode or ""), to_int(game_id, 0), str(room_id or "")
        )

    async def multiplayer_check(self, mode: str = "", game_id: int = 0, core: str = "", room_id: str = ""):
        return await asyncio.to_thread(
            self.multiplayer_service.check, str(mode or ""), to_int(game_id, 0), str(core or ""), str(room_id or "")
        )

    async def multiplayer_modes(self, game_id: int = 0, room_id: str = ""):
        return await asyncio.to_thread(self.multiplayer_service.modes, to_int(game_id, 0), str(room_id or ""))

    async def multiplayer_pick_game_file(self, game_id: int = 0, path: str = ""):
        game_id, path = to_int(game_id, 0), str(path or "")
        game_id = await asyncio.to_thread(self.non_ra_index.resolve, game_id)
        if not is_game_id(game_id) or not path.startswith("/"):
            return {"ok": False, "error": "unreadable"}
        if is_non_ra_game(game_id):
            return await asyncio.to_thread(self._pick_non_ra_file, game_id, path)
        web_api_key = str(self.settings_store.load_config().get("webApiKey", "")).strip()
        if not web_api_key:
            return {"ok": False, "error": "no_account"}
        try:
            async with self._ra_slot():
                game, hashes = await self.run_ra(self._picked_game_ra_data, game_id, web_api_key)
        except Exception as e:
            decky.logger.info("multiplayer: couldn't read RA's data for a picked file (%s)", type(e).__name__)
            return {"ok": False, "error": "no_network"}
        return await asyncio.to_thread(self.multiplayer_service.pick_game_file, game_id, path, game, hashes)

    def _pick_non_ra_file(self, game_id: int, path: str) -> dict:
        system_id, digests = self.multiplayer_service.non_ra_file(game_id)
        entry = self.non_ra_index.entries().get(game_id)
        title = self.game_info_store.get(game_id).get("title") \
            or (entry or picked_entry({"path": path, "systemId": system_id}))["title"]
        hashes = [{"md5": digest} for digest in digests]
        picked = self.multiplayer_service.pick_game_file(game_id, path, {"ConsoleID": system_id, "Title": title}, hashes)
        return picked if picked["ok"] or entry else {**picked, "title": ""}

    def _picked_game_ra_data(self, game_id: int, web_api_key: str):
        game = self.ra.get_game(game_id, web_api_key)
        hashes = self.game_hashes_service.get_game_hashes(web_api_key, game_id)
        if not isinstance(game, dict) or hashes.get("error"):
            raise ValueError("no game data")
        return game, hashes.get("results") or []

    async def multiplayer_forget_picked_game(self, game_id: int = 0):
        return await asyncio.to_thread(self.multiplayer_service.forget_picked_game, to_int(game_id, 0))

    async def multiplayer_pick_start_folder(self):
        return {"ok": True, "folder": await asyncio.to_thread(self.multiplayer_service.pick_start_folder)}

    async def multiplayer_host(
        self, mode: str = "", game_id: int = 0, hardcore: bool = False, core: str = "", share: bool = False,
        name: str = "", size: int = 4, password: str = "", status: str = "", where: str = "local",
        watch: bool = False, friends: bool = False, voice: bool = False, screen: str = "", check_frames: int = 600,
        _steady_wifi: bool = True, swap: bool = False, broadcast: bool = False,
    ):
        return await self.multiplayer_service.host(
            str(mode or ""), to_int(game_id, 0), bool(hardcore), str(core or ""), bool(share), str(name or ""),
            min(max(to_int(size, 4), 2), 10), str(password or ""), str(status or ""),
            "online" if where == "online" else "local", bool(watch), bool(friends), voice is True, str(screen or ""),
            to_int(check_frames, 600), swap is True, broadcast is True,
        )

    async def multiplayer_room_options(self, hardcore=None, core=None, share=None, watch=None, voice=None,
                                       adapter=None, check_frames=None, steady_wifi=None, bitrate=None, uhd=None,
                                       locked=None, swap=None, broadcast=None):
        return await self.multiplayer_service.room_options(
            None if hardcore is None else bool(hardcore),
            None if core is None else str(core),
            None if share is None else bool(share),
            None if watch is None else bool(watch),
            None if voice is None else bool(voice),
            None if adapter is None else str(adapter),
            None if check_frames is None else to_int(check_frames, 600),
            None if steady_wifi is None else bool(steady_wifi),
            None if bitrate is None else to_int(bitrate, 0),
            None if uhd is None else bool(uhd),
            None if locked is None else bool(locked),
            None if swap is None else bool(swap),
            None if broadcast is None else bool(broadcast),
        )

    async def multiplayer_set_pads(self, count: int = 0):
        return self.multiplayer_service.set_pads(count)

    async def multiplayer_game_options(self, game_id: int = 0):
        return await asyncio.to_thread(self.multiplayer_service.game_options, to_int(game_id, 0))

    async def multiplayer_set_game_options(self, game_id: int = 0, options=None):
        return await asyncio.to_thread(self.multiplayer_service.set_game_options, to_int(game_id, 0),
                                       options if isinstance(options, dict) else {})

    async def multiplayer_change_game(self, mode: str = "", game_id: int = 0, core: str = ""):
        return await self.multiplayer_service.change_game(str(mode or ""), to_int(game_id, 0), str(core or ""))

    async def multiplayer_guest_games(self):
        return await asyncio.to_thread(self._dressed_games, self.multiplayer_service.guest_games)

    def _dressed_games(self, listing) -> dict:
        found = listing()
        if not found["ok"]:
            return found
        games = [self._dress(game) for game in found["games"]]
        games.sort(key=lambda game: game["title"].lower())
        return {**found, "games": games}

    async def multiplayer_guest_game(self, game_id: int = 0):
        return await self.multiplayer_service.guest_game(to_int(game_id, 0))

    async def multiplayer_close_room(self):
        return self.multiplayer_service.close_room()

    async def multiplayer_drop_seat(self, seat: int = 0, name: str = ""):
        return self.multiplayer_service.drop_seat(to_int(seat, 0), str(name or ""))

    async def multiplayer_give_controls(self, seat: int = 0):
        return await self.multiplayer_service.give_controls(to_int(seat, 0))

    async def multiplayer_join(self, room_id: str = "", password: str = "", hardcore: bool = False):
        return await self.multiplayer_service.join(str(room_id or ""), str(password or ""), bool(hardcore))

    async def multiplayer_set_ready(self, ready: bool = False, reason: str = ""):
        if ready:
            await asyncio.to_thread(self.multiplayer_service.redecide_if_changed)
            await self.multiplayer_service.first_status()
        return self.multiplayer_service.set_ready(bool(ready), str(reason or ""))

    async def multiplayer_say(self, text: str = ""):
        return await self.multiplayer_service.say(str(text or ""))

    async def multiplayer_start(self, screen: str = ""):
        return await self.multiplayer_service.start_round(str(screen or ""))

    async def multiplayer_start_cancel(self, error: str = ""):
        return self.multiplayer_service.start_cancel(str(error or ""))

    async def multiplayer_vote_start(self, kind: str = "", games=None):
        listed = [to_int(game, 0) for game in games[:8]] if isinstance(games, list) else []
        return await self.multiplayer_service.vote_start("pick" if kind == "pick" else "vote", listed)

    async def multiplayer_vote_cancel(self):
        return self.multiplayer_service.vote_cancel()

    async def multiplayer_vote(self, vote: int = 0, pick: int = 0):
        return await self.multiplayer_service.vote(to_int(vote, 0), to_int(pick, 0))

    async def multiplayer_take_refresh_note(self):
        due = self._notices_due()
        if due:
            self.settings_store.mark_refresh_note_shown()
            self.settings_store.mark_exit_note_shown()
        return {"ok": True, "show": due}

    async def multiplayer_refresh_note_due(self):
        return {"ok": True, "show": self._notices_due()}

    def _notices_due(self) -> bool:
        cfg = self.settings_store.load_config()
        return not self.settings_store.get_refresh_note_shown(cfg) and not self.settings_store.get_exit_note_shown(cfg)

    async def running_game_closable(self, appid: int = 0):
        return await asyncio.to_thread(self.multiplayer_service.running_game_closable, to_int(appid, 0))

    async def close_running_game(self, appid: int = 0):
        return await asyncio.to_thread(self.multiplayer_service.close_running_game, to_int(appid, 0))

    async def retroarch_quit_hotkey(self):
        return self._with_combo_confirm(await asyncio.to_thread(quit_hotkey.status, self.user_home))

    async def set_retroarch_quit_combo(self, value: str = ""):
        return self._with_combo_confirm(await self._change_retroarch_hotkey(quit_hotkey.set_quit_combo, str(value or "")))

    async def set_retroarch_quit_confirm(self, on: bool = False):
        return self._with_combo_confirm(await self._change_retroarch_hotkey(quit_hotkey.set_quit_confirm, on is True))

    def _with_combo_confirm(self, result: dict) -> dict:
        if "value" in result:
            result["confirmCombo"] = quit_hotkey.combo_confirms(self.multiplayer_service.retroarch_version())
        return result

    async def retroarch_menu_hotkey(self):
        return await asyncio.to_thread(menu_hotkey.status, self.user_home)

    async def set_retroarch_menu_combo(self, value: str = ""):
        return await self._change_retroarch_hotkey(menu_hotkey.set_menu_combo, str(value or ""))

    async def _change_retroarch_hotkey(self, change, value):
        try:
            return await asyncio.to_thread(change, self.user_home, value)
        except Exception as e:
            decky.logger.warning("retroarch: couldn't change a combo setting (%s: %s)", type(e).__name__, e)
            return {"ok": False, "error": "failed"}

    async def multiplayer_lounge(self, game: str = "", act: str = "", cell: int = 0, to: int = 0):
        return await self.multiplayer_service.lounge_press(str(game or ""), str(act or ""), to_int(cell, 0), to_int(to, 0))

    async def multiplayer_leave(self):
        return self.multiplayer_service.leave()

    async def multiplayer_room_status(self):
        return self.multiplayer_service.room_status()

    async def stream_pad_swap(self):
        return await asyncio.to_thread(self.multiplayer_service.stream_pad_swap)

    async def multiplayer_prepare_launch(self, original: str = "", hardcore: bool = False, screen: str = "",
                                         name: str = "", steam_input=None):
        return await asyncio.to_thread(
            self.multiplayer_service.prepare_launch, str(original or ""), bool(hardcore), str(screen or "")[:16],
            str(name or "")[:256], steam_input,
        )

    async def multiplayer_launch_started(self):
        result = self.multiplayer_service.launch_started()
        if result.get("ok") and not result.get("streamClient"):
            self._spawn_background_task(self.note_game_played(result.get("gameId")))
        return result

    async def multiplayer_launch_held(self):
        return self.multiplayer_service.launch_held()

    async def multiplayer_launch_ended(self):
        return self.multiplayer_service.launch_ended()

    async def multiplayer_status(self):
        return self.multiplayer_service.status()

    async def multiplayer_play_info(self, game_id: int = 0, choice=None, mode: str = "", base_id=None):
        return await asyncio.to_thread(self.multiplayer_service.play_info, to_int(game_id, 0), _choice(choice),
                                       str(mode or ""), to_int(base_id, 0) or None)

    async def multiplayer_search_marks(self, game_ids=None):
        wanted = [to_int(value, 0) for value in game_ids] if isinstance(game_ids, list) else []
        return await asyncio.to_thread(self.multiplayer_service.search_marks, [gid for gid in wanted if is_game_id(gid)][:60])

    async def multiplayer_prepare_play(self, game_id: int = 0, original: str = "", name: str = "", choice=None,
                                       steam_input=None, pads: int = 0, base_id=None):
        return await asyncio.to_thread(
            self.multiplayer_service.prepare_play, to_int(game_id, 0), str(original or ""), str(name or "")[:256],
            _choice(choice), steam_input, to_int(pads, 0), to_int(base_id, 0) or None,
        )

    async def multiplayer_set_play_adapter(self, game_id: int = 0, adapter: str = ""):
        return await asyncio.to_thread(self.multiplayer_service.set_play_adapter, to_int(game_id, 0), str(adapter or ""))

    async def multiplayer_set_controls_option(self, game_id: int = 0, key: str = "", value: str = ""):
        return await asyncio.to_thread(self.multiplayer_service.set_controls_option, to_int(game_id, 0), str(key or ""),
                                       str(value or ""))

    async def multiplayer_set_dolphin_option(self, game_id: int = 0, key: str = "", value: str = ""):
        return await asyncio.to_thread(self.multiplayer_service.set_dolphin_option, to_int(game_id, 0), str(key or ""),
                                       str(value or ""))

    async def multiplayer_set_skip_boot_logo(self, game_id: int = 0, value: str = ""):
        return await asyncio.to_thread(self.multiplayer_service.set_skip_boot_logo, to_int(game_id, 0), str(value or ""))

    async def multiplayer_set_retroarch_shaders(self, game_id: int = 0, value: str = ""):
        return await asyncio.to_thread(self.multiplayer_service.set_retroarch_shaders, to_int(game_id, 0),
                                       str(value or ""))

    async def multiplayer_set_retroarch_bilinear(self, game_id: int = 0, value: str = ""):
        return await asyncio.to_thread(self.multiplayer_service.set_retroarch_bilinear, to_int(game_id, 0),
                                       str(value or ""))

    async def multiplayer_retroarch_use_vulkan(self, game_id: int = 0):
        return await asyncio.to_thread(self.multiplayer_service.retroarch_use_vulkan, to_int(game_id, 0))

    async def multiplayer_play_choices(self, game_id: int = 0):
        return await asyncio.to_thread(self.multiplayer_service.play_choices, to_int(game_id, 0))

    async def multiplayer_couch_choices(self, game_id: int = 0):
        return await asyncio.to_thread(self.multiplayer_service.couch_choices, to_int(game_id, 0))

    async def multiplayer_install_rows(self, mode: str = "", game_id: int = 0):
        return await asyncio.to_thread(self.multiplayer_service.install_rows, str(mode or ""), to_int(game_id, 0))

    async def multiplayer_save_play_pick(self, game_id: int = 0, use: str = "", pick=None):
        game_id = to_int(game_id, 0)
        saved = await asyncio.to_thread(self.multiplayer_service.save_play_pick, game_id, str(use or ""), _choice(pick))
        await self.multiplayer_service.refresh_room_pick(game_id)
        return saved

    async def multiplayer_set_version(self, game_id: int = 0, version: str = ""):
        game_id = to_int(game_id, 0)
        saved = await asyncio.to_thread(self.multiplayer_service.set_game_version, game_id, str(version or ""))
        if saved.get("ok"):
            await self.multiplayer_service.refresh_room_pick(game_id)
        return saved

    async def multiplayer_set_disc(self, game_id: int = 0, disc: str = ""):
        game_id = to_int(game_id, 0)
        saved = await asyncio.to_thread(self.multiplayer_service.set_game_disc, game_id, str(disc or ""))
        if saved.get("ok"):
            await self.multiplayer_service.refresh_room_pick(game_id)
        return saved

    async def multiplayer_version_labels(self, game_id: int = 0, base_id=None):
        game_id, base_id = to_int(game_id, 0), to_int(base_id, 0) or None
        if not is_ra_game(game_id) or not await asyncio.to_thread(self.multiplayer_service.version_labels_needed, game_id):
            return await asyncio.to_thread(self.multiplayer_service.play_info, game_id, None, "", base_id)
        fetched = await self._fetch_version_labels(game_id)
        if fetched is not True:
            return fetched
        return await asyncio.to_thread(self.multiplayer_service.play_info, game_id, None, "", base_id)

    async def multiplayer_version_name(self, game_id: int = 0, version: str = ""):
        game_id, version = to_int(game_id, 0), str(version or "").lower()
        if not is_ra_game(game_id):
            return {"ok": False, "name": ""}
        name = await asyncio.to_thread(self.multiplayer_service.version_name, game_id, version)
        if name is None and await asyncio.to_thread(self.multiplayer_service.version_labels_due, game_id):
            await self._fetch_version_labels(game_id)
            name = await asyncio.to_thread(self.multiplayer_service.version_name, game_id, version)
        return {"ok": True, "name": name or ""}

    async def _fetch_version_labels(self, game_id: int):
        web_api_key = str(self.settings_store.load_config().get("webApiKey", "")).strip()
        if not web_api_key:
            self.multiplayer_service.version_labels_failed(game_id)
            return {"ok": False, "needsSettings": True}
        try:
            async with self._ra_slot():
                found = await self.run_ra(self.game_hashes_service.get_game_hashes, web_api_key, game_id)
        except Exception as e:
            decky.logger.info("versions: couldn't read RA's names for %s (%s)", game_id, type(e).__name__)
            self.multiplayer_service.version_labels_failed(game_id)
            return {"ok": False}
        if not isinstance(found, dict) or found.get("error") or not isinstance(found.get("results"), list) \
                or not found["results"]:
            self.multiplayer_service.version_labels_failed(game_id)
            return {"ok": False}
        await asyncio.to_thread(self.multiplayer_service.save_version_labels, game_id, found["results"])
        return True

    async def multiplayer_open_in_desktop(self, tool: str = ""):
        return await asyncio.to_thread(self.multiplayer_service.open_in_desktop, str(tool or ""))

    async def multiplayer_restore_record(self):
        return await asyncio.to_thread(self.multiplayer_service.restore_record)

    async def multiplayer_note_rename(self, session: str = "", renamed: str = ""):
        return await asyncio.to_thread(self.multiplayer_service.note_rename, str(session or ""),
                                       str(renamed or "")[:256])

    async def multiplayer_note_profiles(self, session: str = "", profiles=None):
        return await asyncio.to_thread(self.multiplayer_service.note_profiles, str(session or ""), profiles)

    async def multiplayer_clear_restore(self, session: str = ""):
        result = await asyncio.to_thread(self.multiplayer_service.clear_restore, str(session or ""))
        if result.get("ok"):
            self.multiplayer_service.warm_library_soon()
        return result

    async def multiplayer_voice_join(self, on: bool = False):
        return self.multiplayer_service.voice_join(on is True)

    async def multiplayer_voice_send(self, to: int = 0, kind: str = "", sdp: str = "", gen: int = 0):
        if type(to) is not int or type(gen) is not int or not isinstance(kind, str) or not isinstance(sdp, str):
            return {"ok": False, "error": "seat"}
        return await self.multiplayer_service.voice_send(to, kind, sdp, gen)

    async def multiplayer_voice_canceller(self, on: bool = False):
        return await asyncio.to_thread(self.multiplayer_service.voice_canceller, on is True)

    async def multiplayer_voice_duck(self, on: bool = False, db=-12):
        return self.multiplayer_service.voice_duck(on is True, db)

    async def multiplayer_voice_config(self):
        return self.multiplayer_service.voice_config()

    async def multiplayer_voice_log(self, line: str = "", debug: bool = True):
        text = " ".join(str(line or "").split())[:300]
        if text and (debug is False or getattr(self, "_debug_logging", False)):
            decky.logger.info("voice: %s", text)
        return {"ok": True}

    async def multiplayer_log(self, line: str = ""):
        text = " ".join(str(line or "").split())[:400]
        if text:
            decky.logger.info("mp: %s", text)
        return {"ok": True}

    async def multiplayer_game_streams(self):
        return await asyncio.to_thread(self.multiplayer_service.game_streams)

    async def multiplayer_game_volume_records(self):
        return await asyncio.to_thread(self.multiplayer_service.game_volume_records)

    async def multiplayer_game_volume_record(self, app: str = "", original=None, level=None):
        return await asyncio.to_thread(self.multiplayer_service.game_volume_record, app, original, level)

    async def multiplayer_game_volume_put_back(self, app: str = "", levels=None):
        if not isinstance(levels, list):
            levels = []
        return await asyncio.to_thread(self.multiplayer_service.put_back_game_volume, app, levels[:32])

    async def multiplayer_room_volumes_get(self, game_id: int = 0):
        if type(game_id) is not int:
            return {"ok": False}
        output = await asyncio.to_thread(self.voice_canceller.output)
        levels = await asyncio.to_thread(self.multiplayer_volumes_store.get, game_id, output)
        return {"ok": True, "output": output, **levels}

    async def multiplayer_room_volumes_set(self, game_id: int = 0, game: int = 0, incoming: int = 0, output: str = "",
                                           duck=None, duck_strength=None):
        if type(game_id) is not int or not isinstance(output, str):
            return {"ok": False}
        return {"ok": await asyncio.to_thread(self.multiplayer_volumes_store.set, game_id, game, incoming, output,
                                              duck, duck_strength)}

    async def multiplayer_output_volume_get(self):
        volume = await asyncio.to_thread(self.voice_canceller.output_volume)
        return {"ok": volume is not None, "volume": volume}

    async def multiplayer_output_volume_set(self, volume: int = 0):
        return {"ok": await asyncio.to_thread(self.voice_canceller.set_output_volume, volume)}

    async def multiplayer_debug_voice(self, name: str = "", on: bool = False):
        return self.multiplayer_service.debug_voice(str(name or ""), on is True)

    async def multiplayer_debug_voice_relay(self, on: bool = False):
        return self.multiplayer_service.debug_voice("relay", on is True)

    async def multiplayer_debug_stream_relay(self, on: bool = False):
        return self.multiplayer_service.debug_stream_relay(bool(on))

    async def multiplayer_debug_server_door(self, on: bool = False):
        return self.multiplayer_service.debug_server_door(bool(on))

    async def multiplayer_debug_no_amd(self, on: bool = False):
        return self.multiplayer_service.debug_no_amd(bool(on))

    async def multiplayer_debug_proc(self):
        return await asyncio.to_thread(self.multiplayer_service.debug_processes)

    async def multiplayer_debug_shortcut_index(self, check: bool = False):
        return await asyncio.to_thread(self.multiplayer_service.shortcut_index_info, check is True)

    async def multiplayer_friends(self):
        return self.multiplayer_friends_service.state()

    async def multiplayer_friend_add(self, name: str = ""):
        name = str(name or "").strip()
        if not name or len(name) > 32:
            return {"ok": False, "error": "no_user"}
        cfg = self.settings_store.load_config()
        web_api_key = str(cfg.get("webApiKey", "")).strip()
        try:
            async with self._ra_slot():
                profile = await self.run_ra(self.ra.get_user_profile, name, web_api_key)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return {"ok": False, "error": "no_user"}
            return {"ok": False, "error": "ra_unreachable"}
        except Exception as e:
            decky.logger.warning("friends: the RetroAchievements lookup failed (%s)", type(e).__name__)
            return {"ok": False, "error": "ra_unreachable"}
        return await self.multiplayer_friends_service.add_profile(name, profile)

    async def multiplayer_friend_add_seat(self, seat: int = 0, ulid: str = ""):
        return await self.multiplayer_friends_service.add_seat(to_int(seat, 0), str(ulid or ""))

    async def multiplayer_friend_answer(self, ulid: str = "", accept: bool = False):
        return await self.multiplayer_friends_service.answer(str(ulid or ""), bool(accept))

    async def multiplayer_friend_remove(self, ulid: str = ""):
        return await self.multiplayer_friends_service.remove(str(ulid or ""))

    async def multiplayer_running_app(self, name: str = ""):
        self.multiplayer_friends_service.running_app(str(name or ""))
        if name:
            await self.multiplayer_service.stop_parked_for_game()
        return {"ok": True}

    async def multiplayer_friend_dismiss(self, ulid: str = ""):
        return await asyncio.to_thread(self.multiplayer_friends_service.dismiss, str(ulid or ""))

    async def multiplayer_friend_messages(self, ulid: str = ""):
        return await asyncio.to_thread(self.multiplayer_friends_service.messages, str(ulid or ""))

    async def multiplayer_friend_send(self, ulid: str = "", text: str = ""):
        return await self.multiplayer_friends_service.send_message(str(ulid or ""), str(text or ""))

    async def multiplayer_friend_invite(self, ulid: str = ""):
        return await self.multiplayer_friends_service.invite(str(ulid or ""))

    async def multiplayer_friend_join(self, ulid: str = "", password: str = "", hardcore: bool = False):
        return await self.multiplayer_friends_service.join_friend(str(ulid or ""), str(password or ""),
                                                                  bool(hardcore))

    async def multiplayer_accept_invite(self, invite: str = "", hardcore: bool = False):
        return await self.multiplayer_friends_service.accept_invite(str(invite or ""), bool(hardcore))

    async def multiplayer_join_broadcast(self, room: str = "", hardcore: bool = False):
        return await self.multiplayer_friends_service.join_broadcast(str(room or ""), bool(hardcore))

    async def multiplayer_send_sos(self):
        return await self.multiplayer_service.send_sos()

    async def multiplayer_friend_avatars(self, pics=None, fetch=True):
        wanted = [str(pic) for pic in pics or [] if isinstance(pic, str)][:100]
        async with self._image_slot():
            return await self.run_cdn(self.icon_service.get_pic_avatars, wanted, fetch is not False)

    async def multiplayer_load_collage(self):
        collage = await asyncio.to_thread(self.cache_store.load_card_collage)
        return {"ok": True, "collage": collage}

    async def multiplayer_save_collage(self, collage=None):
        if not _collage_shape(collage):
            return {"ok": False}
        kept = {"key": collage["key"], "image": collage["image"], "tile": collage["tile"]}
        await asyncio.to_thread(self.cache_store.save_card_collage, kept)
        return {"ok": True}


def _choice(value):
    return value if isinstance(value, dict) else None


def _collage_shape(value):
    if not isinstance(value, dict):
        return False
    image = value.get("image")
    tile = value.get("tile")
    return (isinstance(value.get("key"), str) and len(value["key"]) < 200
            and isinstance(image, str) and image.startswith("data:image/") and len(image) < 8_000_000
            and isinstance(tile, list) and len(tile) == 4
            and all(isinstance(uri, str) and uri.startswith("data:image/") and len(uri) < 1_000_000
                    for uri in tile))
