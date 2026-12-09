import threading
from pathlib import Path

import bluetooth_adapter
import decky
import dolphin_hotkeys
import dolphin_ini
import multiplayer_session as session

SYSTEMS = {session.GAMECUBE_SYSTEM: "gamecube", session.WII_SYSTEM: "wii"}
INSTALLS = ("flatpak", "appimage")


def mapping_system(system_id: int) -> str:
    return SYSTEMS.get(system_id, "")


def takes_mappings(system_id: int, emulator: str, install: str) -> bool:
    return bool(mapping_system(system_id)) and emulator == "dolphin" and install in INSTALLS


class DolphinGameMappings:
    def __init__(self, *, store, mappings_store, settings_store, apply, bluetooth, user_home):
        self._store = store
        self._settings_store = settings_store
        self._mappings = mappings_store
        self._apply = apply
        self._bluetooth = bluetooth
        self._home = Path(user_home)
        self._lock = threading.Lock()

    def live_ids(self) -> set:
        return {mapping["id"] for mapping in self._mappings.load_all().get("mappings", [])}

    def mappings_for(self, system: str) -> list:
        return [mapping for mapping in self._mappings.load_all().get("mappings", []) if mapping.get("system") == system]

    def slots(self, game_id: int) -> dict:
        return self._store.get(game_id, self.live_ids())

    def set_slot(self, game_id: int, slot: str, mapping_id: str):
        return self._store.set(game_id, slot, mapping_id, self.live_ids())

    def set_passthrough(self, game_id: int, enabled: bool):
        return self._store.set_passthrough(game_id, enabled, self.live_ids())

    def play_passthrough(self, game_id: int, system_id: int, install: str) -> bool:
        if not self._wants_passthrough(game_id, system_id, install):
            return False
        bluetooth_adapter.ensure_access()
        if self.passthrough_keys(game_id, system_id, install) is None:
            decky.logger.warning("dolphin mappings: no Bluetooth adapter Dolphin can open, game %s launches with "
                                 "its Play mapping instead of passthrough", game_id)
            return False
        decky.logger.info("dolphin mappings: game %s launches with Bluetooth passthrough on the %s install",
                          game_id, install)
        return True

    def passthrough_keys(self, game_id: int, system_id: int, install: str):
        if not self._wants_passthrough(game_id, system_id, install):
            return None
        if not any(bluetooth_adapter.has_access(adapter) for adapter in bluetooth_adapter.usb_adapters()):
            return None
        keys = ["Dolphin.BluetoothPassthrough.Enabled=True", "Dolphin.Core.WiimoteContinuousScanning=False"]
        saved = dolphin_hotkeys.read_section(session.dolphin_config(self._home, install), "BluetoothPassthrough") or {}
        if bluetooth_adapter.stale_choice(saved.get("VID"), saved.get("PID")):
            keys += ["Dolphin.BluetoothPassthrough.VID=-1", "Dolphin.BluetoothPassthrough.PID=-1"]
        return keys

    def _wants_passthrough(self, game_id: int, system_id: int, install: str) -> bool:
        if mapping_system(system_id) != "wii" or install not in INSTALLS:
            return False
        return bool(self._store.get(game_id, self.live_ids())["passthrough"])

    def room_launch(self, install: str, netplay: bool) -> None:
        if install not in INSTALLS:
            return
        with self._lock:
            result = self._bluetooth(session.dolphin_config(self._home, install).parent, netplay)
        if not result.get("ok"):
            decky.logger.warning("dolphin mappings: couldn't turn Bluetooth passthrough off on the %s install (%s)",
                                 install, result.get("error", "failed"))

    def play_uses_real_wiimotes(self, game_id: int, system_id: int) -> bool:
        if mapping_system(system_id) != "wii":
            return False
        mappings = {mapping["id"]: mapping for mapping in self._mappings.load_all().get("mappings", [])}
        mapping = mappings.get(self._store.get(game_id, set(mappings))["play"])
        if mapping is None or mapping.get("system") != "wii":
            return False
        return any(dolphin_ini.is_real_wiimote("wii", player) for player in mapping.get("players") or [])

    def apply(self, game_id: int, system_id: int, install: str, slot: str) -> bool:
        with self._lock:
            system = mapping_system(system_id)
            config = session.dolphin_config(self._home, install) if install in INSTALLS else None
            if not system or config is None:
                return False
            mappings = {mapping["id"]: mapping for mapping in self._mappings.load_all().get("mappings", [])}
            mapping_id = self._store.get(game_id, set(mappings))[slot]
            if not mapping_id:
                self._debug("game %s has no %s mapping", game_id, slot)
                return False
            if mappings[mapping_id].get("system") != system:
                self._debug("game %s's %s mapping is for the other console", game_id, slot)
                return False
            result = self._apply(mapping_id, [config.parent])
            if not result.get("ok"):
                decky.logger.info("dolphin mappings: launching game %s without its %s mapping (%s)", game_id, slot,
                                  result.get("error", "failed"))
                return False
            decky.logger.info("dolphin mappings: applied game %s's %s mapping to the %s install", game_id, slot,
                              install)
            return True

    def _debug(self, message: str, *args) -> None:
        try:
            on = self._settings_store.get_debug_logging(self._settings_store.load_config())
        except Exception:
            on = False
        if on:
            decky.logger.info("dolphin mappings: " + message, *args)
