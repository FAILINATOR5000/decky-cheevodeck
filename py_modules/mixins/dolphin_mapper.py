import asyncio
import os
import stat
from pathlib import Path

import decky
import dolphin_ini
import dolphin_seed
import multiplayer_session as session

from dolphin_ini import DOLPHIN_FLATPAK_APP_ID
from mixins._context import PluginContext
from services.dolphin_game_mappings import mapping_system
from utils import open_dir, to_int, user_file_target


STEAMDECK_CONTROLLER_VID = "28de"
STEAMDECK_CONTROLLER_PID = "1205"
USB_DEVICES_DIR = Path("/sys/bus/usb/devices")
USB_DRIVER_DIR = Path("/sys/bus/usb/drivers/usb")
STEAM_VIRTUAL_PADS = Path(".local/share/Steam/config/virtualgamepadinfo.txt")

_chown_warned = False

_dolphin_ini_lock = dolphin_ini.INI_LOCK


class DolphinMapperMixin(PluginContext):
    """IPC surface for the Dolphin Mapper utility: mapping CRUD, the generator
    inject, the Bluetooth-passthrough toggle (the one knob that edits Dolphin.ini),
    and the persisted A-button list mode (settings.json only, not Dolphin's config).
    None of these touch RA, so there's no _ra_slot() here; the file writes run
    off-thread to keep the event loop responsive."""

    def _dolphin_config_targets(self):
        home = self.user_home
        appimage_config = session.dolphin_config(home, "appimage").parent
        flatpak_root = home / ".var" / "app" / DOLPHIN_FLATPAK_APP_ID
        flatpak_config = session.dolphin_config(home, "flatpak").parent
        return [
            {"name": "appimage", "marker": appimage_config, "config_dir": appimage_config},
            {"name": "flatpak", "marker": flatpak_root, "config_dir": flatpak_config},
        ]

    def _chown_to_user(self, path):
        global _chown_warned

        try:
            st = self.user_home.stat()
            if isinstance(path, int):
                os.fchown(path, st.st_uid, st.st_gid)
            else:
                os.chown(path, st.st_uid, st.st_gid, follow_symlinks=False)
        except OSError as exc:
            if not _chown_warned:
                _chown_warned = True
                decky.logger.warning(
                    "dolphin mapper: chown back to the user failed (%s: %s) for %s; "
                    "further failures this session stay quiet",
                    type(exc).__name__,
                    exc,
                    path,
                )

    def _detected_dolphin_targets(self):
        targets = self._dolphin_config_targets()
        detected = [t for t in targets if t["marker"].exists()]
        return detected if detected else [targets[0]]

    async def list_dolphin_mappings(self):
        self._seed_dolphin_mappings_if_needed()
        passthrough = self.settings_store.get_dolphin_bluetooth_passthrough(self.settings_store.load_config())
        return {**self.dolphin_mappings_store.load_all(), "dolphinBluetoothPassthrough": passthrough,
                "passthroughSupported": not session.is_steam_deck()}

    def _seed_dolphin_mappings_if_needed(self) -> None:
        cfg = self.settings_store.load_config()
        if self.settings_store.get_dolphin_mappings_seeded(cfg):
            return
        result = self.dolphin_mappings_store.seed(dolphin_seed.build_seed_mappings())
        if result.get("ok"):
            self.settings_store.mark_dolphin_mappings_seeded()

    async def reset_dolphin_mappings(self):
        self.dolphin_mappings_store.clear_all()
        result = self.dolphin_mappings_store.seed(dolphin_seed.build_seed_mappings())
        if not result.get("ok"):
            return result
        self.settings_store.mark_dolphin_mappings_seeded()
        return result

    async def clear_dolphin_mappings(self):
        self.settings_store.mark_dolphin_mappings_seeded()
        return self.dolphin_mappings_store.clear_all()

    async def save_dolphin_mapping(self, mapping):
        return self.dolphin_mappings_store.upsert(mapping)

    async def delete_dolphin_mapping(self, mapping_id):
        return self.dolphin_mappings_store.delete(mapping_id)

    async def reorder_dolphin_mappings(self, ordered_ids):
        return self.dolphin_mappings_store.reorder(ordered_ids)

    async def apply_dolphin_mapping(self, mapping_id):
        return await asyncio.to_thread(self._apply_dolphin_mapping_sync, mapping_id)

    def _apply_dolphin_mapping_sync(self, mapping_id, config_dirs=None):
        with _dolphin_ini_lock:
            data = self.dolphin_mappings_store.load_all()
            mapping = next((m for m in data["mappings"] if m["id"] == mapping_id), None)
            if mapping is None:
                return {"ok": False, "error": "not_found"}

            if self.emulator_login_sync_service.is_dolphin_running():
                return {"ok": False, "error": "dolphin_running"}

            system = mapping["system"]
            content = dolphin_ini.generate_ini(str(self.dolphin_defaults_dir), mapping)
            scanning = dolphin_ini.needs_scanning(mapping)
            filename = dolphin_ini.output_filename(system)

            other = dolphin_ini.other_system(system)
            other_content = dolphin_ini.generate_empty_ini(other)
            other_filename = dolphin_ini.output_filename(other)

            si_devices = dolphin_ini.gc_si_devices(mapping)

            writes = []
            written = []
            targets = self._detected_dolphin_targets() if config_dirs is None else [
                {"name": "launch", "config_dir": config_dir} for config_dir in config_dirs
            ]
            for target in targets:
                config_dir = target["config_dir"]
                writes.append((config_dir / filename, content))
                writes.append((config_dir / other_filename, other_content))

                writes.append((config_dir / "Dolphin.ini", [
                    ("Core", "SIDevice{}".format(port), value)
                    for port, value in enumerate(si_devices)
                ] + [
                    ("BluetoothPassthrough", "Enabled", "False"),
                    ("Core", "WiimoteContinuousScanning", "True" if scanning else "False"),
                ]))

                written.append({
                    "name": target["name"],
                    "dir": str(config_dir),
                    "file": filename,
                    "cleared": other_filename,
                    "ports": list(si_devices),
                })

            if not self._write_ini_files(writes):
                return {"ok": False, "error": "write_failed"}
            passthrough = self.settings_store.update_dolphin_bluetooth_passthrough(False)
            self.settings_store.update_dolphin_continuous_scanning(scanning)
            return {"ok": True, "file": filename, "cleared": other_filename, "targets": written,
                    "dolphinBluetoothPassthrough": passthrough}

    def _dolphin_game_mappings_sync(self, game_id):
        self._seed_dolphin_mappings_if_needed()
        system_id, _name = self.multiplayer_service.game_system(game_id)
        system = mapping_system(system_id)
        slots = self.dolphin_launch_mappings.slots(game_id)
        target = self.multiplayer_service.play_mapping_target(game_id) if system else None
        return {"ok": True, "system": system, **slots, "automap": bool(target and target["automap"]),
                "passthroughSupported": not session.is_steam_deck(),
                "mappings": self.dolphin_launch_mappings.mappings_for(system) if system else []}

    async def dolphin_game_mappings(self, game_id: int = 0):
        game_id = to_int(game_id, 0)
        if game_id <= 0:
            return {"ok": False}
        return await asyncio.to_thread(self._dolphin_game_mappings_sync, game_id)

    async def set_dolphin_game_passthrough(self, game_id: int = 0, enabled: bool = False):
        game_id = to_int(game_id, 0)
        if game_id <= 0:
            return {"ok": False}
        saved = await asyncio.to_thread(self.dolphin_launch_mappings.set_passthrough, game_id, enabled is True)
        if saved is None:
            return {"ok": False}
        return {"ok": True, **saved}

    async def set_dolphin_game_mapping(self, game_id: int = 0, slot: str = "", mapping_id: str = ""):
        game_id = to_int(game_id, 0)
        if game_id <= 0 or not isinstance(slot, str) or not isinstance(mapping_id, str):
            return {"ok": False}
        saved = await asyncio.to_thread(self.dolphin_launch_mappings.set_slot, game_id, slot, mapping_id)
        if saved is None:
            return {"ok": False}
        return {"ok": True, **saved}

    async def dolphin_mapping_play_started(self, game_id: int = 0, choice=None, pads: int = 0):
        game_id = to_int(game_id, 0)
        if game_id <= 0:
            return {"ok": False}
        needs = await asyncio.to_thread(self.multiplayer_service.play_needs_prepare, game_id,
                                        choice if isinstance(choice, dict) else None, to_int(pads, 0))
        target = needs["target"]
        if target is None:
            return {"ok": True, "applied": False, "prepare": bool(needs["tap"] or needs["controls"])}
        if await asyncio.to_thread(self.dolphin_launch_mappings.play_passthrough, game_id, target["systemId"],
                                   target["install"]):
            return {"ok": True, "applied": False, "prepare": True}
        if target["automap"]:
            decky.logger.info("dolphin mappings: EmuDeck's AutoMap sets the controls for this launch, game %s's "
                              "play mapping is not applied", game_id)
            return {"ok": True, "applied": False, "prepare": True}
        applied = await asyncio.to_thread(self.dolphin_launch_mappings.apply, game_id, target["systemId"],
                                          target["install"], "play")
        return {"ok": True, "applied": applied, "prepare": True}

    def _read_sysfs(self, path):
        try:
            return path.read_text().strip()
        except (OSError, ValueError):
            return None

    def _find_deck_controller_path(self):
        """The Deck built-in controller's USB bus path (e.g. "3-3"), found by
        VID/PID.

        Cached, so a re-bind still works after an unbind drops it from the
        scan. Returns None on non-Deck hardware.
        """
        if USB_DEVICES_DIR.exists():
            for dev in USB_DEVICES_DIR.iterdir():
                vid = self._read_sysfs(dev / "idVendor")
                if vid != STEAMDECK_CONTROLLER_VID:
                    continue
                pid = self._read_sysfs(dev / "idProduct")
                if pid == STEAMDECK_CONTROLLER_PID:
                    self._deck_controller_usb_path = dev.name
                    return dev.name
        return getattr(self, "_deck_controller_usb_path", None)

    def _deck_controller_bound(self, usb_path):
        return (USB_DRIVER_DIR / usb_path).exists()

    def _deck_controller_status(self):
        path = self._find_deck_controller_path()
        if not path:
            return {"present": False, "disabled": False}
        return {
            "present": True,
            "disabled": not self._deck_controller_bound(path),
        }

    def _write_usb_action(self, action, usb_path):
        target = USB_DRIVER_DIR / action
        try:
            target.write_text(usb_path)
            return True, None
        except Exception as e:
            return False, "{}: {}".format(type(e).__name__, e)

    def _restore_deck_controller_safe(self):
        try:
            path = getattr(self, "_deck_controller_usb_path", None) or self._find_deck_controller_path()
            if path and not self._deck_controller_bound(path):
                self._write_usb_action("bind", path)
        except Exception:
            pass

    async def get_deck_controller_status(self):
        return await asyncio.to_thread(self._deck_controller_status)

    async def set_deck_controller_disabled(self, disabled):
        return await asyncio.to_thread(self._set_deck_controller_disabled_sync, bool(disabled))

    def _set_deck_controller_disabled_sync(self, disabled):
        path = self._find_deck_controller_path()
        if not path:
            return {"ok": False, "error": "no_deck_controller", "status": self._deck_controller_status()}

        if disabled:
            ok, detail = self._write_usb_action("unbind", path)
        else:
            ok, detail = self._write_usb_action("bind", path)

        status = self._deck_controller_status()
        if not ok:
            return {"ok": False, "error": "write_failed", "detail": detail, "path": path, "status": status}
        return {"ok": True, "status": status}

    async def set_dolphin_bluetooth_passthrough(self, enabled):
        return await asyncio.to_thread(self._set_dolphin_bluetooth_passthrough_sync, bool(enabled))

    def _set_dolphin_bluetooth_passthrough_sync(self, enabled):
        with _dolphin_ini_lock:
            if self.emulator_login_sync_service.is_dolphin_running():
                current = self.settings_store.get_dolphin_bluetooth_passthrough(
                    self.settings_store.load_config()
                )
                return {"ok": False, "error": "dolphin_running", "dolphinBluetoothPassthrough": current}

            writes = []
            for target in self._detected_dolphin_targets():
                writes += self._passthrough_writes(target["config_dir"], enabled)
            if not self._write_ini_files(writes):
                current = self.settings_store.get_dolphin_bluetooth_passthrough(
                    self.settings_store.load_config()
                )
                return {"ok": False, "error": "write_failed", "dolphinBluetoothPassthrough": current}
            value = self.settings_store.update_dolphin_bluetooth_passthrough(enabled)
            if enabled:
                self.settings_store.update_dolphin_continuous_scanning(False)
            return {"ok": True, "dolphinBluetoothPassthrough": value}

    def _passthrough_writes(self, config_dir, enabled):
        edits = [("BluetoothPassthrough", "Enabled", "True" if enabled else "False")]
        if not enabled:
            return [(config_dir / "Dolphin.ini", edits)]
        edits.append(("Core", "WiimoteContinuousScanning", "False"))
        return [(config_dir / "Dolphin.ini", edits), (config_dir / "WiimoteNew.ini", [("BalanceBoard", "Source", "0")])]

    def _dolphin_ini_flag(self, config_dir, section, key):
        try:
            text = (config_dir / "Dolphin.ini").read_text(encoding="utf-8", errors="replace")
        except OSError:
            return False
        header = "[{}]".format(section)
        in_section = False
        for line in text.splitlines():
            stripped = line.strip()
            if stripped.startswith("[") and stripped.endswith("]"):
                in_section = stripped == header
            elif in_section and "=" in stripped:
                name, _, value = stripped.partition("=")
                if name.strip() == key:
                    return value.strip().lower() == "true"
        return False

    def _set_launch_bluetooth_sync(self, config_dir, passthrough, scanning_off=False):
        with _dolphin_ini_lock:
            if self.emulator_login_sync_service.is_dolphin_running():
                return {"ok": False, "error": "dolphin_running"}
            if passthrough:
                writes = self._passthrough_writes(config_dir, True)
            else:
                edits = []
                if self._dolphin_ini_flag(config_dir, "BluetoothPassthrough", "Enabled"):
                    edits.append(("BluetoothPassthrough", "Enabled", "False"))
                if scanning_off and self._dolphin_ini_flag(config_dir, "Core", "WiimoteContinuousScanning"):
                    edits.append(("Core", "WiimoteContinuousScanning", "False"))
                if not edits:
                    return {"ok": True}
                writes = [(config_dir / "Dolphin.ini", edits)]
            if not self._write_ini_files(writes):
                return {"ok": False, "error": "write_failed"}
            self.settings_store.update_dolphin_bluetooth_passthrough(passthrough)
            if passthrough or scanning_off:
                self.settings_store.update_dolphin_continuous_scanning(False)
            return {"ok": True}

    async def save_dolphin_mapper_mode(self, mode):
        value = self.settings_store.update_dolphin_mapper_mode(mode)
        return {"ok": True, "dolphinMapperMode": value}

    async def save_dolphin_system_filter(self, value):
        return {
            "ok": True,
            "dolphinSystemFilter": self.settings_store.update_dolphin_system_filter(value),
        }

    async def save_dolphin_advanced_collapsed(self, value):
        return {
            "ok": True,
            "dolphinAdvancedCollapsed": self.settings_store.update_dolphin_advanced_collapsed(value),
        }

    async def save_dolphin_pad_order_collapsed(self, value):
        return {
            "ok": True,
            "dolphinPadOrderCollapsed": self.settings_store.update_dolphin_pad_order_collapsed(value),
        }

    async def get_steam_controller_slots(self):
        return await asyncio.to_thread(self._steam_controller_slots_sync)

    def _steam_controller_slots_sync(self):
        try:
            text = (self.user_home / STEAM_VIRTUAL_PADS).read_text(encoding="utf-8", errors="replace")
        except OSError:
            return {"slots": []}
        blocks = []
        for line in text.splitlines():
            line = line.strip()
            if line.startswith("[slot ") and line.endswith("]"):
                number = line[len("[slot "):-1].strip()
                blocks.append({"slot": int(number) if number.isdigit() else len(blocks)})
            elif blocks and "=" in line:
                key, _sep, value = line.partition("=")
                blocks[-1][key.strip()] = value.strip()
        mapper_types = {name: kind for kind, name in dolphin_ini.SDL_DEVICE_NAMES.items()}
        slots = []
        for block in blocks:
            name = block.get("name", "")
            slots.append({
                "slot": block["slot"],
                "name": name,
                "vid": block.get("VID", "").lower(),
                "pid": block.get("PID", "").lower(),
                "handle": block.get("handle", ""),
                "type": block.get("type", ""),
                "mapperType": mapper_types.get(name),
            })
        return {"slots": slots}

    async def save_dolphin_collapsed_tags(self, tags):
        return self.dolphin_mappings_store.set_collapsed_tags(tags)

    def _set_ini_value(self, text: str, section: str, key: str, value: str) -> str:
        """Set `key = value` under `[section]` in a Dolphin .ini, preserving the
        rest of the file.

        Creates the key, and the section, if absent. Hand-rolled rather than
        configparser so nothing ever reflows or loses the exact formatting
        Dolphin is picky about elsewhere.
        """
        lines = text.splitlines()

        section_header = "[{}]".format(section)
        out = []
        in_section = False
        section_found = False
        key_written = False

        for line in lines:
            stripped = line.strip()
            is_header = stripped.startswith("[") and stripped.endswith("]")
            if is_header:
                if in_section and not key_written:
                    out.append("{} = {}".format(key, value))
                    key_written = True
                in_section = stripped == section_header
                if in_section:
                    section_found = True
                out.append(line)
                continue

            if in_section and "=" in stripped and stripped.split("=", 1)[0].strip() == key:
                if not key_written:
                    out.append("{} = {}".format(key, value))
                    key_written = True
                continue

            out.append(line)

        if in_section and not key_written:
            out.append("{} = {}".format(key, value))
            key_written = True

        if not section_found:
            if out and out[-1].strip() != "":
                out.append("")
            out.append(section_header)
            out.append("{} = {}".format(key, value))

        text = "\n".join(out)
        if not text.endswith("\n"):
            text += "\n"
        return text

    def _write_ini_files(self, writes) -> bool:
        prepared = set()
        done = []
        try:
            home = self.user_home.stat()
            owner = (home.st_uid, home.st_gid)
        except OSError:
            owner = None
        try:
            for path, change in writes:
                config_dir = path.parent
                if config_dir not in prepared:
                    made = []
                    probe = config_dir
                    while not probe.exists() and probe.parent != probe:
                        made.append(probe)
                        probe = probe.parent
                    config_dir.mkdir(parents=True, exist_ok=True)
                    for level in made:
                        self._chown_to_user(level)
                    prepared.add(config_dir)

                real = user_file_target(path, owner)
                previous = real.read_bytes() if real.exists() else None
                if isinstance(change, str):
                    data = change.encode("utf-8")
                else:
                    text = previous.decode("utf-8") if previous is not None else ""
                    for section, key, value in change:
                        text = self._set_ini_value(text, section, key, value)
                    data = text.encode("utf-8")
                self._replace_ini_file(real, data)
                done.append((real, previous))
        except (OSError, ValueError) as exc:
            decky.logger.warning(
                "dolphin mapper: writing %s failed (%s: %s), undoing %d earlier write(s)",
                path,
                type(exc).__name__,
                exc,
                len(done),
            )
            for real, previous in reversed(done):
                try:
                    if previous is None:
                        real.unlink()
                    else:
                        self._replace_ini_file(real, previous)
                except OSError as undo_exc:
                    decky.logger.warning(
                        "dolphin mapper: could not undo the write to %s (%s: %s)",
                        real,
                        type(undo_exc).__name__,
                        undo_exc,
                    )
            return False
        return True

    def _replace_ini_file(self, real: Path, data: bytes) -> None:
        dir_fd = open_dir(real.parent, real.parent)
        try:
            try:
                mode = stat.S_IMODE(os.stat(real.name, dir_fd=dir_fd, follow_symlinks=False).st_mode)
            except FileNotFoundError:
                mode = None
            tmp = "." + real.name + ".cheevodeck-tmp"
            try:
                os.unlink(tmp, dir_fd=dir_fd)
            except FileNotFoundError:
                pass
            fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, 0o666, dir_fd=dir_fd)
            try:
                with os.fdopen(fd, "wb") as handle:
                    handle.write(data)
                    if mode is not None:
                        os.fchmod(handle.fileno(), mode)
                    self._chown_to_user(handle.fileno())
                os.replace(tmp, real.name, src_dir_fd=dir_fd, dst_dir_fd=dir_fd)
            except Exception:
                try:
                    os.unlink(tmp, dir_fd=dir_fd)
                except OSError:
                    pass
                raise
        finally:
            os.close(dir_fd)
