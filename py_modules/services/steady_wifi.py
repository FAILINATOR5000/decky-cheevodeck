import os
import queue
import shutil
import socket
import threading
import time
from pathlib import Path

import decky
import nm_dbus
import subprocess_util
from services.offline_hotspot_service import _SSID as HOTSPOT_SSID
from services.offline_hotspot_service import AP_INTERFACE, wifi_driver
from utils import child_owner, ensure_dir, is_newer_schema, load_json_file, report_newer_schema, save_json_file

CURRENT_SCHEMA_VERSION = 1
RECORD = "steady_wifi.json"

WPA = "fi.w1.wpa_supplicant1"
WPA_PATH = "/fi/w1/wpa_supplicant1"
WPA_INTERFACE = "fi.w1.wpa_supplicant1.Interface"
WPA_NETWORK = "fi.w1.wpa_supplicant1.Network"
WPA_BSS = "fi.w1.wpa_supplicant1.BSS"
IWD = "net.connman.iwd"
NO_NETWORK = "/"
AP_MODE = "2"
CONNECTED = "completed"
DOWN_STATES = ("disconnected", "inactive", "interface_disabled")
DEVICE_TYPE_ETHERNET = 1
UNKNOWN_OBJECT = "org.freedesktop.DBus.Error.UnknownObject"
WPA_CONTROL_DIR = "/run/wpa_supplicant"
CONTROL_CLIENT_DIR = "/run/cheevodeck"

POLL_SECONDS = 10
CALL_SECONDS = 5
STEAMOSCTL_SECONDS = 10
IW_SECONDS = 3
LEFTOVER_RETRY_SECONDS = 180
UNLOAD_SECONDS = 3.0
RETRY_ENGAGE_SECONDS = 30
WAKE_JUMP_SECONDS = 5

POWER_ON = "enabled"
POWER_OFF = "disabled"

MAIN_KNOB = "mpSteadyWifi"
LEVER_KNOBS = {
    "scans": "steadyWifiScans",
    "power": "steadyWifiPower",
    "pcie": "steadyWifiPcie",
    "driver": "steadyWifiDriver",
    "buffers": "steadyWifiBuffers",
    "lock": "steadyWifiLock",
    "band": "steadyWifiBand",
    "watchdog": "steadyWifiWatchdog",
    "wake": "steadyWifiWake",
}

PCIE_LINK = ("l0s_aspm", "l1_aspm", "l1_1_aspm", "l1_2_aspm", "l1_1_pcipm", "l1_2_pcipm")
PCIE_RESTORE = ("link/l0s_aspm", "link/l1_aspm", "link/l1_1_pcipm", "link/l1_2_pcipm", "link/l1_1_aspm",
                "link/l1_2_aspm", "power/control")

DRIVER_CHIP = "rtw88_8822ce"
DRIVER_PARAMS = ("sys/module/rtw88_core/parameters/disable_lps_deep", "sys/module/rtw88_pci/parameters/disable_aspm")

BUFFERS = (
    ("proc/sys/net/core/rmem_max", 16777216),
    ("proc/sys/net/core/wmem_max", 16777216),
    ("proc/sys/net/core/rmem_default", 1048576),
    ("proc/sys/net/core/wmem_default", 1048576),
    ("proc/sys/net/core/netdev_max_backlog", 5000),
    ("proc/sys/net/core/netdev_budget", 600),
    ("proc/sys/net/core/netdev_budget_usecs", 8000),
)

STRONG_SIGNAL = -60
USABLE_SIGNAL = -70
STRONGER_BY = 12
FRESH_BSS_SECONDS = 120
ROAM_WAIT_SECONDS = 3.0
STRANDED_SECONDS = 60
BAND_DOWN_SECONDS = 30
REPIN_GAP_SECONDS = 300

STALL_TICK_SECONDS = 2
STALL_DUMP_SECONDS = 5
FLOWING_BYTES_PER_SECOND = 2_000_000 // 8
COLLAPSED_RATE = 54.0
COLLAPSED_SHARE = 0.25
COLLAPSED_SIGNAL = -65
UNKNOWN_RATE = 15.0
UNKNOWN_SIGNAL = -60
HEALTHY_NEEDED = 12
HEALTHY_KEPT = 120
STALL_WINDOW = 4
STALL_BAD = 3
REATTACH_GAP_SECONDS = 120
REATTACH_GAP_MAX = 960
REATTACH_AGAIN_SECONDS = 60
REATTACH_LIMIT = 3
REATTACH_LIMIT_SECONDS = 30 * 60

DRIVER_FAILURES = ("failed to leave ips state", "failed to read ASPM", "failed to power on mac", "ath11k_pci",
                   "mhi")


class SteadyWifi:
    def __init__(self, *, runtime_dir, user_home, debug_on, settings_store=None, root="/"):
        self._record = Path(runtime_dir) / RECORD
        self._user_home = Path(user_home)
        self._debug_on = debug_on
        self._settings = settings_store
        self._root = Path(root)
        self._hotspot = None
        self._lock = threading.Lock()
        self._jobs = queue.SimpleQueue()
        self._worker = None
        self._state = None
        self._wanted = False
        self._room_off = False
        self._closed = False
        self._deadline = 0.0
        self._last_try = 0.0
        self._watch_stop = None
        self._wake = threading.Event()
        self._reasons = set()
        self._reasons_lock = threading.Lock()
        self._stall_stop = None
        self._failing = False

    def set_hotspot(self, hotspot) -> None:
        self._hotspot = hotspot

    @property
    def active(self) -> bool:
        return self._state is not None

    def engage(self, *, round_only: bool = False) -> None:
        self._submit(self._engage, round_only)

    def round_ended(self) -> None:
        self._submit(self._round_ended)

    def release(self) -> None:
        self._submit(self._release)

    def refresh(self) -> None:
        self._submit(self._refresh)

    def retry(self) -> None:
        now = time.monotonic()
        if self._wanted and self._state is None and now - self._last_try >= RETRY_ENGAGE_SECONDS:
            self._last_try = now
            self._submit(self._engage, False)

    def stream_started(self, guest: bool) -> None:
        self._submit(self._stream_started, guest)

    def stream_ended(self) -> None:
        self._stop_stall_watch()

    def start_round(self, on: bool) -> None:
        if on:
            self.engage()

    def end_round(self) -> None:
        self.release()

    def _submit(self, job, *args) -> None:
        self._jobs.put((job, args))
        if self._worker is None:
            self._worker = threading.Thread(target=self._run_jobs, name="steady-wifi", daemon=True)
            self._worker.start()

    def _run_jobs(self) -> None:
        while True:
            job, args = self._jobs.get()
            try:
                job(*args)
            except Exception as e:
                decky.logger.warning("steady wifi: %s failed (%s)", job.__name__, type(e).__name__)

    def _debug(self, message: str, *args) -> None:
        try:
            on = self._debug_on()
        except Exception:
            on = False
        if on:
            decky.logger.info("steady wifi: " + message, *args)

    def _failed(self, what: str, error: Exception) -> None:
        if not self._failing:
            self._failing = True
            decky.logger.warning("steady wifi: %s (%s)", what, error)

    def _budget(self, seconds: float) -> float:
        if not self._deadline:
            return seconds
        return max(0.2, min(seconds, self._deadline - time.monotonic()))

    def _levers(self):
        if self._settings is None:
            return dict.fromkeys(LEVER_KNOBS, True)
        cfg = self._settings.load_config()
        if not cfg.get(MAIN_KNOB, True):
            return None
        return {lever: bool(cfg.get(knob, True)) for lever, knob in LEVER_KNOBS.items()}

    def _engage(self, round_only: bool) -> None:
        with self._lock:
            if self._closed:
                return
            levers = self._levers()
            if levers is None:
                self._wanted = False
                if not round_only:
                    self._room_off = True
                self._debug("off on this device, nothing changed")
                return
            if round_only and self._room_off:
                return
            if not round_only:
                self._wanted = True
            if self._state is not None:
                return
            self._failing = False
            leftover = {}
            if self._record.exists():
                raw = self._load_record()
                if raw is not None:
                    leftover = self._put_back(raw, "an earlier room")
            try:
                state = self._apply(levers, round_only, leftover)
            except Exception as e:
                self._failed("couldn't change the Wi-Fi settings", e)
                if leftover:
                    self._save_record(leftover)
                return
            if state is None:
                if leftover:
                    self._save_record(leftover)
                return
            self._state = state
            self._start_watcher()

    def _apply(self, levers: dict, round_only: bool, leftover: dict):
        bus = _open_bus()
        try:
            station = _station(bus)
            if station is None:
                self._debug("skipped (no Wi-Fi device)")
                return None
            device, iface = station
            route = _default_route_interface()
            if not route:
                self._debug("skipped (no network)")
                return None
            if route != iface and _device_type(bus, route) == DEVICE_TYPE_ETHERNET:
                self._debug("skipped (wired, %s)", route)
                self._wanted = False
                return None
            if not _has_default_route(iface):
                self._debug("skipped (not on Wi-Fi, %s)", route)
                return None
            target = self._current_network(bus, iface)
            hotspot = self._hotspot_role(target)
            if hotspot == "host" or (target is not None and target["mode"] == AP_MODE):
                self._debug("skipped (this device is the hotspot)")
                self._wanted = False
                return None
            if hotspot == "guest" and not round_only:
                self._debug("on the Offline Hotspot, waiting for the round")
                return None
            if hotspot == "guest":
                levers = {lever: on and lever in ("scans", "power") for lever, on in levers.items()}
            state = {
                "schemaVersion": CURRENT_SCHEMA_VERSION,
                "iface": iface,
                "device": device,
                "path": target["path"] if target is not None else "",
                "network": target["network"] if target is not None else "",
                "ssid": target["ssid"] if target is not None else "",
                "bgscanBefore": target["bgscan"] if target is not None else "",
                "bgscanChanged": False,
                "powerSaveChanged": False,
                "bootId": self._boot_id(),
                "scope": "round" if hotspot == "guest" else "room",
                "hotspot": hotspot == "guest",
                "levers": levers,
                "at": int(time.time()),
            }
            for key in ("bgscanChanged", "powerSaveChanged", "iwPowerChanged", "pcie", "driver", "buffers"):
                if key in leftover:
                    state[key] = leftover[key]
            if state["bgscanChanged"]:
                state["bgscanBefore"] = leftover.get("bgscanBefore", "")
            for key in ("lock", "band"):
                if key in leftover:
                    state[key] = leftover[key]
            channels = self._card_channels(iface) if levers["lock"] or levers["band"] else None
            steps = (
                ("scans", self._apply_scans, (state, bus, target)),
                ("power saving", self._apply_power, (state, leftover)),
                ("card sleep", self._apply_pcie, (state, leftover)),
                ("driver", self._apply_driver, (state, target, leftover)),
                ("access point", self._apply_lock, (state, bus, target, channels)),
                ("band", self._apply_band, (state, bus, target, channels)),
            )
            said = []
            for name, step, args in steps:
                if state["hotspot"] and name not in ("scans", "power saving"):
                    continue
                try:
                    said.append(step(*args))
                except Exception as e:
                    said.append(f"{name}: couldn't ({type(e).__name__})")
            if state["hotspot"]:
                said.append("nothing else on the Offline Hotspot")
            self._save_record(state)
        finally:
            bus.close()
        decky.logger.info("steady wifi: on for the %s (%s)", state["scope"], "; ".join(word for word in said if word))
        return state

    def _hotspot_role(self, target) -> str:
        if self._hotspot is not None:
            status = self._hotspot.status()
            if status.get("state") != "off" and status.get("role") in ("host", "guest"):
                return status["role"]
        if target is not None and HOTSPOT_SSID.fullmatch(target["ssid"]):
            return "guest"
        return ""

    def _current_network(self, bus, iface: str, quiet: bool = False):
        timeout = self._budget(CALL_SECONDS)
        if not _has_owner(bus, WPA, timeout):
            if not quiet:
                self._debug("scans left alone (%s)", "iwd backend" if _has_owner(bus, IWD) else "no wpa_supplicant")
            return None
        path = bus.call(WPA, WPA_PATH, WPA, "GetInterface", "s", (iface,), timeout=timeout)[0]
        return _network_at(bus, path, timeout)

    def _apply_scans(self, state: dict, bus, target) -> str:
        if not state["levers"]["scans"]:
            return "scans: off in Options"
        if target is None:
            return "scans left alone"
        if state["bgscanChanged"]:
            return "scans already off from before"
        if target["bgscan"] == "":
            return "scans already off"
        if target["bssid"]:
            return "scans left alone (pinned by something else)"
        state["bgscanChanged"] = True
        self._save_record(state)
        try:
            _set_block(bus, target["network"], bgscan="")
        except nm_dbus.DBusError as e:
            state["bgscanChanged"] = False
            self._failed("couldn't turn the scans off", e)
            return "scans: couldn't turn off"
        return f"scans off, was '{target['bgscan']}'"

    def _apply_power(self, state: dict, leftover: dict) -> str:
        if not state["levers"]["power"]:
            return "power saving: off in Options"
        words = []
        if leftover.get("powerSaveChanged") is True:
            words.append("power saving already off from before")
        else:
            power = self._read_power()
            if power == POWER_ON:
                state["powerSaveChanged"] = True
                self._save_record(state)
                if self._write_power(POWER_OFF):
                    words.append("power saving off, was on")
                else:
                    state["powerSaveChanged"] = False
            elif power == POWER_OFF:
                words.append("power saving already off")
            else:
                words.append("power saving left alone")
        if not state["hotspot"]:
            words.append(self._assert_iw_power(state))
        return ", ".join(word for word in words if word)

    def _assert_iw_power(self, state: dict) -> str:
        now = self._iw_power(state["iface"])
        if now != "on":
            return "radio already off" if now == "off" else ""
        state["iwPowerChanged"] = True
        self._save_record(state)
        code, _out, err = subprocess_util.run_command(["iw", "dev", state["iface"], "set", "power_save", "off"],
                                                      timeout=IW_SECONDS)
        if code != 0:
            self._failed("couldn't turn the radio's power saving off", RuntimeError(err.strip()[:200]))
            return "radio: couldn't turn off"
        return "radio power saving off"

    def _iw_power(self, iface: str) -> str:
        code, out, _err = subprocess_util.run_command(["iw", "dev", iface, "get", "power_save"],
                                                      timeout=self._budget(IW_SECONDS))
        if code != 0:
            return ""
        return out.strip().rsplit(" ", 1)[-1].lower()

    def _session_env(self) -> dict:
        owner = child_owner()
        uid = owner[0] if owner else os.getuid()
        runtime = f"/run/user/{uid}"
        return {
            "HOME": str(self._user_home),
            "PATH": "/usr/bin:/bin:/usr/local/bin",
            "XDG_RUNTIME_DIR": runtime,
            "DBUS_SESSION_BUS_ADDRESS": f"unix:path={runtime}/bus",
        }

    def _read_power(self) -> str:
        env = self._session_env()
        if shutil.which("steamosctl", path=env["PATH"]) is None:
            self._debug("power saving left alone (no steamosctl)")
            return ""
        code, out, err = subprocess_util.run_command(
            ["steamosctl", "get-wifi-power-management-state"], timeout=self._budget(STEAMOSCTL_SECONDS), env=env,
            as_data_owner=True,
        )
        words = out.split()
        state = words[-1] if code == 0 and words else ""
        if state not in (POWER_ON, POWER_OFF):
            self._failed("couldn't read Wi-Fi power saving", RuntimeError(err.strip()[:200] or f"exit {code}"))
            return ""
        return state

    def _write_power(self, state: str) -> bool:
        code, _out, err = subprocess_util.run_command(
            ["steamosctl", "set-wifi-power-management-state", state], timeout=self._budget(STEAMOSCTL_SECONDS),
            env=self._session_env(), as_data_owner=True,
        )
        if code != 0:
            self._failed(f"couldn't set Wi-Fi power saving {state}", RuntimeError(err.strip()[:200] or f"exit {code}"))
            return False
        return True

    def _path(self, relative: str) -> Path:
        return self._root / relative

    def _write_files(self, state: dict, lever: str, plan) -> int:
        entries = state.setdefault(lever, [])
        planned = [[str(path), before, wanted] for path, before, wanted in plan if before != wanted]
        if not planned:
            return 0
        entries.extend(planned)
        self._save_record(state)
        written = 0
        for entry in planned:
            try:
                _write_text(entry[0], entry[2])
                written += 1
            except OSError as e:
                entries.remove(entry)
                self._failed(f"couldn't write {entry[0]}", e)
        self._save_record(state)
        return written

    def _apply_pcie(self, state: dict, leftover: dict) -> str:
        if not state["levers"]["pcie"]:
            return "card sleep: off in Options"
        if leftover.get("pcie"):
            return "card sleep already off from before"
        device = self._path(f"sys/class/net/{state['iface']}/device").resolve()
        if not (device / "link").is_dir():
            return "card sleep left alone (no PCIe link)"
        baseline = []
        for name in (*(f"link/{name}" for name in PCIE_LINK), "power/control"):
            path = device / name
            try:
                baseline.append((path, _read_text(path)))
            except OSError:
                continue
        plan = [(path, before, ("on" if path.name == "control" else "0") if before in ("1", "auto") else before)
                for path, before in baseline]
        written = self._write_files(state, "pcie", plan)
        return f"card sleep off ({written} states)" if written else "card sleep already off"

    def _apply_driver(self, state: dict, target, leftover: dict) -> str:
        if not state["levers"]["driver"] or wifi_driver(state["iface"]) != DRIVER_CHIP:
            return ""
        if leftover.get("driver"):
            return "driver power saving already off from before"
        if not self._driver_safe(state, target):
            self._debug("driver params skipped (not connected, or radio power saving on)")
            return "driver power saving skipped (not safe right now)"
        plan = []
        for relative in DRIVER_PARAMS:
            path = self._path(relative)
            try:
                plan.append((path, _read_text(path), "Y"))
            except OSError:
                return "driver power saving left alone (no params)"
        written = self._write_files(state, "driver", plan)
        return "driver power saving off" if written else "driver power saving already off"

    def _driver_safe(self, state: dict, target) -> bool:
        if target is None or target.get("state") != CONNECTED:
            return False
        return self._iw_power(state["iface"]) == "off"

    def _apply_buffers(self, state: dict) -> str:
        plan = []
        for relative, wanted in BUFFERS:
            path = self._path(relative)
            try:
                before = _read_text(path)
                plan.append((path, before, str(max(int(before), wanted))))
            except (OSError, ValueError):
                continue
        written = self._write_files(state, "buffers", plan)
        return f"network buffers raised ({written})" if written else "network buffers already large"

    def _apply_lock(self, state: dict, bus, target, channels) -> str:
        if not state["levers"]["lock"]:
            return "access point: off in Options"
        if state.get("lock"):
            return "access point still pinned from before"
        if target is None or target.get("state") != CONNECTED:
            return "access point left alone (not connected)"
        if target["bssid"]:
            return "access point left alone (pinned by something else)"
        rows = _bss_table(bus, target["path"])
        current = next((row for row in rows if row["current"]), None)
        if current is None:
            return "access point left alone (no current access point)"
        pick = _pick_access_point(current, rows, self._six_ok(target, channels), state["levers"]["band"])
        return self._pin(state, bus, target, current, pick)

    def _pin(self, state: dict, bus, target, current, pick) -> str:
        state["lock"] = {"network": target["network"], "bssid": pick["bssid"], "at": time.monotonic()}
        self._save_record(state)
        try:
            _set_block(bus, target["network"], bssid=pick["bssid"])
        except nm_dbus.DBusError as e:
            state.pop("lock", None)
            self._save_record(state)
            return f"access point: couldn't pin ({e.name})"
        if pick["bssid"] == current["bssid"]:
            return f"pinned to ..{pick['bssid'][-8:]}"
        if self._roam(bus, target["path"], pick["bssid"]):
            return f"moved to {_band_words(pick['freq'])} ..{pick['bssid'][-8:]} and pinned"
        try:
            _set_block(bus, target["network"], bssid="any")
        except nm_dbus.DBusError:
            return f"couldn't move to ..{pick['bssid'][-8:]} or unpin"
        state.pop("lock", None)
        self._save_record(state)
        return f"couldn't move to ..{pick['bssid'][-8:]}, left unpinned"

    def _roam(self, bus, path: str, bssid: str) -> bool:
        try:
            bus.call(WPA, path, WPA_INTERFACE, "Roam", "s", (bssid,), timeout=CALL_SECONDS)
        except nm_dbus.DBusError:
            return False
        deadline = time.monotonic() + ROAM_WAIT_SECONDS
        while time.monotonic() < deadline:
            time.sleep(0.2)
            try:
                now = _read_bss(bus, bus.get(WPA, path, WPA_INTERFACE, "CurrentBSS", timeout=CALL_SECONDS))
                state = bus.get(WPA, path, WPA_INTERFACE, "State", timeout=CALL_SECONDS)
            except nm_dbus.DBusError:
                continue
            if now is not None and now["bssid"] == bssid and state == CONNECTED:
                return True
        return False

    def _six_ok(self, target, channels) -> bool:
        if not channels or not any(_band(freq) == 0 for freq in channels):
            return False
        return "SAE" in target["key_mgmt"].split() and target["ieee80211w"] not in ("", "0")

    def _apply_band(self, state: dict, bus, target, channels) -> str:
        if not state["levers"]["band"]:
            return "band: off in Options"
        if state.get("band"):
            return "band still held from before"
        if target is None or target.get("state") != CONNECTED:
            return ""
        if target["freq_list"]:
            return "band left alone (set by something else)"
        try:
            now = _read_bss(bus, bus.get(WPA, target["path"], WPA_INTERFACE, "CurrentBSS", timeout=CALL_SECONDS))
        except nm_dbus.DBusError:
            now = None
        if now is None:
            return ""
        band = _band(now["freq"])
        freqs = [freq for freq in channels or () if _band(freq) == band]
        if band == 2 or not freqs:
            return "band left alone (on 2.4 GHz)" if band == 2 else ""
        if band == 0 and not self._six_ok(target, channels):
            return ""
        value = " ".join(str(freq) for freq in freqs)
        state["band"] = {"network": target["network"], "freqList": value}
        self._save_record(state)
        try:
            _set_block(bus, target["network"], freq_list=value)
        except nm_dbus.DBusError as e:
            state.pop("band", None)
            self._save_record(state)
            return f"band: couldn't set ({e.name})"
        return f"held on {_band_words(now['freq'])}"

    def _card_channels(self, iface: str) -> list:
        try:
            phy = _read_text(self._path(f"sys/class/net/{iface}/phy80211/name"))
        except OSError:
            return []
        code, out, _err = subprocess_util.run_command(["iw", "phy", phy, "channels"], timeout=IW_SECONDS)
        if code != 0:
            return []
        found = []
        for line in out.splitlines():
            words = line.replace("*", " ").split()
            if len(words) >= 2 and words[1] == "MHz" and "(disabled)" not in line:
                try:
                    found.append(int(float(words[0])))
                except ValueError:
                    continue
        return found

    def move_pin(self, bus, network: str, was: str, bssid: str) -> bool:
        with self._lock:
            state = self._state
            lock = state.get("lock") if state is not None else None
            if not lock or lock.get("released") or lock["bssid"] != was:
                return False
            lock["bssid"] = bssid
            self._save_record(state)
            _set_block(bus, network, bssid=bssid)
            return True

    def band_freqs(self):
        state = self._state
        band = state.get("band") if state is not None else None
        if not band or band.get("released"):
            return None
        return {int(freq) for freq in band["freqList"].split()}

    def _stream_started(self, guest: bool) -> None:
        with self._lock:
            state = self._state
            if state is None or state["hotspot"] or self._closed:
                return
            if state["levers"]["buffers"] and not state.get("buffers"):
                decky.logger.info("steady wifi: %s for the stream", self._apply_buffers(state))
            if guest and state["levers"]["watchdog"] and self._stall_stop is None:
                stop = threading.Event()
                self._stall_stop = stop
                threading.Thread(target=self._stall_watch, args=(stop, state["iface"], state.get("path", "")),
                                 name="steady-wifi-stall", daemon=True).start()

    def _stop_stall_watch(self) -> None:
        stop, self._stall_stop = self._stall_stop, None
        if stop is not None:
            stop.set()

    def _stall_watch(self, stop: threading.Event, iface: str, path: str) -> None:
        counter = self._path(f"sys/class/net/{iface}/statistics/rx_bytes")
        healthy, recent, fired = [], [], []
        last_bytes, last_dump, gap = None, 0.0, REATTACH_GAP_SECONDS
        while not stop.wait(STALL_TICK_SECONDS):
            try:
                now_bytes = int(_read_text(counter))
            except (OSError, ValueError):
                return
            flowing = last_bytes is not None and (now_bytes - last_bytes) / STALL_TICK_SECONDS >= FLOWING_BYTES_PER_SECOND
            last_bytes = now_bytes
            now = time.monotonic()
            if not flowing or now - last_dump < STALL_DUMP_SECONDS:
                continue
            last_dump = now
            reading = _station_dump(iface)
            if reading is None:
                continue
            rate, signal = reading
            bad = _collapsed(rate, signal, healthy)
            if not bad and rate > COLLAPSED_RATE:
                healthy.append(rate)
                del healthy[:-HEALTHY_KEPT]
            recent.append(bad)
            del recent[:-STALL_WINDOW]
            if sum(recent) < STALL_BAD:
                continue
            fired = [at for at in fired if now - at < REATTACH_LIMIT_SECONDS]
            if (fired and now - fired[-1] < gap) or len(fired) >= REATTACH_LIMIT:
                continue
            if fired and now - fired[-1] < gap + REATTACH_AGAIN_SECONDS:
                gap = min(gap * 2, REATTACH_GAP_MAX)
            fired.append(now)
            recent.clear()
            decky.logger.info("steady wifi: the router got stuck sending at %.1f Mbit/s with a %s dBm signal, "
                              "reconnecting", rate, signal)
            try:
                bus = _open_bus()
                try:
                    bus.call(WPA, path, WPA_INTERFACE, "Reattach", timeout=CALL_SECONDS)
                finally:
                    bus.close()
            except (OSError, nm_dbus.DBusError) as e:
                decky.logger.info("steady wifi: couldn't reconnect (%s)", type(e).__name__)

    def _start_watcher(self) -> None:
        stop = threading.Event()
        self._watch_stop = stop
        threading.Thread(target=self._watch, args=(stop,), name="steady-wifi-watch", daemon=True).start()

    def _stop_watcher(self) -> None:
        stop, self._watch_stop = self._watch_stop, None
        if stop is not None:
            stop.set()
            self._wake.set()

    def _watch(self, stop: threading.Event) -> None:
        listen = None
        calls = None
        clock = _clock_gap()
        follow = {"down_since": 0.0, "off_pin_since": 0.0, "cleared": False}
        try:
            while not stop.is_set():
                if listen is None or listen.closed:
                    listen = self._subscribe()
                self._wake.wait(POLL_SECONDS)
                self._wake.clear()
                with self._reasons_lock:
                    reasons, self._reasons = self._reasons, set()
                gap = _clock_gap()
                slept, clock = gap - clock > WAKE_JUMP_SECONDS, gap
                with self._lock:
                    if stop.is_set() or self._state is None:
                        return
                    try:
                        if calls is None or calls.closed:
                            calls = _open_bus()
                        self._keep_steady(calls, reasons, slept, follow)
                        self._failing = False
                    except Exception as e:
                        if calls is not None:
                            calls.close()
                            calls = None
                        self._failed("couldn't check the Wi-Fi settings", e)
        finally:
            for bus in (listen, calls):
                if bus is not None:
                    bus.close()

    def _subscribe(self):
        try:
            bus = nm_dbus.Bus(on_signal=self._signal).open(timeout=CALL_SECONDS)
        except Exception as e:
            self._debug("couldn't listen for reconnects (%s)", type(e).__name__)
            return None
        try:
            bus.add_match(f"type='signal',sender='{WPA}',interface='{nm_dbus.PROPERTIES}',"
                          f"member='PropertiesChanged',arg0='{WPA_INTERFACE}'")
        except Exception as e:
            self._debug("couldn't listen for reconnects (%s)", type(e).__name__)
        return bus

    def _signal(self, message) -> None:
        if message.member != "PropertiesChanged" or len(message.body) < 2 or message.body[0] != WPA_INTERFACE:
            return
        changed = message.body[1]
        if not isinstance(changed, dict):
            return
        reason = ""
        if changed.get("State") == CONNECTED or "CurrentNetwork" in changed:
            reason = "up"
        elif changed.get("State") in DOWN_STATES or "DisconnectReason" in changed:
            reason = "down"
        if reason:
            with self._reasons_lock:
                self._reasons.add(reason)
            self._wake.set()

    def _keep_steady(self, bus, reasons: set, slept: bool, follow: dict) -> None:
        state = self._state
        levers = state["levers"]
        target = self._current_network(bus, state["iface"], quiet=True)
        now = time.monotonic()
        connected = target is not None and target.get("state") == CONNECTED
        if connected:
            follow["down_since"] = 0.0
            follow["cleared"] = False
        elif not follow["down_since"]:
            follow["down_since"] = now
        if target is not None:
            state["path"] = target["path"]
        scans_back = target is not None and target["mode"] != AP_MODE and target["bgscan"] != ""
        if levers["scans"] and scans_back and (not target["bssid"] or self._own_pin(state, target)):
            _set_block(bus, target["network"], bgscan="")
            state.update(network=target["network"], ssid=target["ssid"], bgscanBefore=target["bgscan"],
                         bgscanChanged=True)
            self._save_record(state)
            decky.logger.info("steady wifi: reconnected, scans off again")
        elif target is not None and target["network"] != state["network"]:
            state.update(network=target["network"], ssid=target["ssid"])
            self._save_record(state)
        if not state["hotspot"] and levers["power"] and ("up" in reasons or slept):
            self._assert_iw_power(state)
        if slept and levers["wake"] and not state["hotspot"]:
            self._woke(state, bus, target)
        if not state["hotspot"]:
            self._keep_pin(state, bus, target, connected, now, follow)
            self._keep_band(state, bus, target, connected, now, follow)

    def _own_pin(self, state: dict, target) -> bool:
        lock = state.get("lock")
        return bool(lock and not lock.get("released") and target["bssid"] == lock["bssid"])

    def _keep_pin(self, state: dict, bus, target, connected: bool, now: float, follow: dict) -> None:
        lock = state.get("lock")
        if not lock or not state["levers"]["lock"]:
            return
        if lock.get("released"):
            if connected and not target["bssid"] and now - lock.get("at", 0.0) >= REPIN_GAP_SECONDS:
                current = _read_bss(bus, bus.get(WPA, target["path"], WPA_INTERFACE, "CurrentBSS",
                                                 timeout=CALL_SECONDS))
                if current is not None and current["bssid"] == lock["bssid"]:
                    _set_block(bus, target["network"], bssid=lock["bssid"])
                    state["lock"] = {"network": target["network"], "bssid": lock["bssid"], "at": now}
                    self._save_record(state)
                    decky.logger.info("steady wifi: back on ..%s, pinned again", lock["bssid"][-8:])
            return
        if connected and (target["network"] != lock["network"] or not target["bssid"]):
            if target["bssid"]:
                state.pop("lock", None)
                self._save_record(state)
                return
            current = _read_bss(bus, bus.get(WPA, target["path"], WPA_INTERFACE, "CurrentBSS", timeout=CALL_SECONDS))
            if current is not None:
                _set_block(bus, target["network"], bssid=current["bssid"])
                state["lock"] = {"network": target["network"], "bssid": current["bssid"], "at": now}
                self._save_record(state)
                decky.logger.info("steady wifi: reconnected, pinned to ..%s", current["bssid"][-8:])
            return
        if not connected and not follow["cleared"]:
            follow["cleared"] = True
            self._clear_ignored(state["iface"])
        off_pin = False
        if connected:
            current = _read_bss(bus, bus.get(WPA, target["path"], WPA_INTERFACE, "CurrentBSS", timeout=CALL_SECONDS))
            off_pin = current is not None and current["bssid"] != lock["bssid"]
        if off_pin and not follow["off_pin_since"]:
            follow["off_pin_since"] = now
        elif not off_pin:
            follow["off_pin_since"] = 0.0
        stranded = follow["down_since"] and now - follow["down_since"] >= STRANDED_SECONDS
        astray = follow["off_pin_since"] and now - follow["off_pin_since"] >= STRANDED_SECONDS
        if stranded or astray:
            try:
                _set_block(bus, lock["network"], bssid="any")
            except nm_dbus.DBusError as e:
                if e.name != UNKNOWN_OBJECT:
                    return
            lock.update(released=True, at=now)
            self._save_record(state)
            decky.logger.info("steady wifi: let go of access point ..%s (%s for %d s)", lock["bssid"][-8:],
                              "offline" if stranded else "on another one", STRANDED_SECONDS)

    def _keep_band(self, state: dict, bus, target, connected: bool, now: float, follow: dict) -> None:
        band = state.get("band")
        if not band or band.get("released") or not state["levers"]["band"]:
            return
        if connected and (target["network"] != band["network"] or not target["freq_list"]):
            now_bss = _read_bss(bus, bus.get(WPA, target["path"], WPA_INTERFACE, "CurrentBSS", timeout=CALL_SECONDS))
            held = _band(int(band["freqList"].split()[0]))
            if target["freq_list"] or now_bss is None or _band(now_bss["freq"]) != held:
                state.pop("band", None)
            else:
                _set_block(bus, target["network"], freq_list=band["freqList"])
                band["network"] = target["network"]
            self._save_record(state)
            return
        if follow["down_since"] and now - follow["down_since"] >= BAND_DOWN_SECONDS:
            try:
                _set_block(bus, band["network"], freq_list="")
            except nm_dbus.DBusError as e:
                if e.name != UNKNOWN_OBJECT:
                    return
            band["released"] = True
            self._save_record(state)
            decky.logger.info("steady wifi: let go of the band (offline for %d s)", BAND_DOWN_SECONDS)

    def _clear_ignored(self, iface: str) -> None:
        local = f"{CONTROL_CLIENT_DIR}/steady-{os.getpid()}"
        sock = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
        try:
            os.makedirs(CONTROL_CLIENT_DIR, exist_ok=True)
            try:
                os.unlink(local)
            except FileNotFoundError:
                pass
            sock.bind(local)
            sock.settimeout(2)
            sock.connect(f"{WPA_CONTROL_DIR}/{iface}")
            sock.send(b"BSSID_IGNORE clear")
            reply = sock.recv(4096).decode(errors="replace").strip()
            self._debug("cleared the ignored access points (%s)", reply)
        except OSError as e:
            self._debug("couldn't clear the ignored access points (%s)", type(e).__name__)
        finally:
            sock.close()
            try:
                os.unlink(local)
            except OSError:
                pass

    def _woke(self, state: dict, bus, target) -> None:
        since = time.time()
        for lever in ("pcie", "driver"):
            if lever == "driver" and not self._driver_safe(state, target):
                continue
            for path, _before, wrote in state.get(lever, []):
                try:
                    if _read_text(path) != wrote:
                        _write_text(path, wrote)
                except OSError:
                    continue
        lock = state.get("lock")
        if lock and not lock.get("released") and target is not None and target.get("state") == CONNECTED:
            rows = _bss_table(bus, target["path"])
            current = next((row for row in rows if row["current"]), None)
            if current is not None and current["signal"] < USABLE_SIGNAL:
                pick = _pick_access_point(current, rows, self._six_ok(target, self._card_channels(state["iface"])),
                                          state["levers"]["band"])
                if pick["bssid"] != current["bssid"]:
                    self._pin(state, bus, target, current, pick)
        decky.logger.info("steady wifi: woke in a room, the fixes are on again")
        code, out, _err = subprocess_util.run_command(
            ["journalctl", "-k", "-o", "cat", "-q", "--no-pager", "--since", f"@{int(since) - 120}"], timeout=2)
        if code == 0:
            for line in out.splitlines():
                if any(word in line for word in DRIVER_FAILURES) and ("fail" in line or "error" in line.lower()):
                    decky.logger.info("steady wifi: the Wi-Fi driver reported after the wake: %s", line.strip()[:200])
                    break

    def _round_ended(self) -> None:
        self._stop_stall_watch()
        if self._state is not None and self._state["scope"] == "round":
            self._release("the round")

    def _release(self, what: str = "the room") -> None:
        self._wanted = False
        self._room_off = False
        self._stop_stall_watch()
        self._stop_watcher()
        with self._lock:
            state, self._state = self._state, None
            if state is None:
                return
            remaining = self._put_back(state, what)
            if remaining:
                self._save_record(remaining)
        if remaining:
            self._retry_soon()

    def _refresh(self) -> None:
        levers = self._levers()
        if levers is None:
            self._release("Steady Wi-Fi was switched off")
            self._room_off = True
            return
        if not levers["watchdog"]:
            self._stop_stall_watch()
        with self._lock:
            state = self._state
            if state is None:
                return
            off = [lever for lever, on in levers.items() if not on and state["levers"].get(lever)]
            if not off:
                return
            for lever in off:
                state["levers"][lever] = False
            part = {key: state[key] for key in ("iface", "network", "bootId", "bgscanBefore")}
            part.update({key: state[key] for key in _keys_for(off) if state.get(key)})
            remaining = self._put_back(part, "a fix was turned off")
            for key in _keys_for(off):
                if key not in remaining:
                    state.pop(key, None)
            self._save_record(state)

    def end(self, *, closing: bool = False) -> dict:
        if closing:
            self._closed = True
        self._wanted = False
        self._room_off = False
        self._stop_stall_watch()
        self._stop_watcher()
        if not self._lock.acquire(timeout=UNLOAD_SECONDS):
            decky.logger.warning("steady wifi: busy, left the put-back to the next start")
            return self._load_record() or {}
        self._deadline = time.monotonic() + UNLOAD_SECONDS
        try:
            state, self._state = self._state, None
            if state is None:
                state = self._load_record() if self._record.exists() else None
            if state is None:
                return {}
            remaining = self._put_back(state, "the room")
            if remaining:
                self._save_record(remaining)
        finally:
            self._deadline = 0.0
            self._lock.release()
        if remaining and not closing:
            self._retry_soon()
        return remaining

    def keep(self, record: dict) -> None:
        if record:
            self._save_record(record)
            self._retry_soon()

    def put_back_leftover(self) -> bool:
        with self._lock:
            if self._state is not None or not self._record.exists():
                return False
            raw = self._load_record()
            if raw is None:
                return False
            remaining = self._put_back(raw, "a room cut short")
            if not remaining:
                return True
            self._save_record(remaining)
        self._retry_soon()
        return True

    def _retry_soon(self) -> None:
        threading.Thread(target=self._retry_leftover, name="steady-wifi-leftover", daemon=True).start()

    def _retry_leftover(self) -> None:
        deadline = time.monotonic() + LEFTOVER_RETRY_SECONDS
        while time.monotonic() < deadline:
            time.sleep(POLL_SECONDS)
            with self._lock:
                if self._state is not None or not self._record.exists():
                    return
                raw = self._load_record()
                if raw is None:
                    return
                remaining = self._put_back(raw, "a room cut short")
                if not remaining:
                    return
                self._save_record(remaining)
        decky.logger.warning("steady wifi: couldn't put every Wi-Fi setting back, trying again next start")

    def _put_back(self, raw: dict, what: str) -> dict:
        remaining = dict(raw)
        said = []
        if raw.get("bootId") and raw.get("bootId") != self._boot_id():
            for key in ("band", "lock", "buffers", "driver", "pcie", "iwPowerChanged"):
                remaining.pop(key, None)
        steps = (
            ("band", self._put_band_back),
            ("lock", self._put_lock_back),
            ("buffers", self._put_files_back),
            ("driver", self._put_files_back),
            ("pcie", self._put_files_back),
            ("powerSaveChanged", self._put_power_back),
            ("iwPowerChanged", self._put_iw_back),
            ("bgscanChanged", self._put_scans_back),
        )
        for key, step in steps:
            if not remaining.get(key):
                remaining.pop(key, None)
                continue
            if key == "iwPowerChanged" and remaining.get("driver"):
                said.append("radio power saving left off until the driver params are back")
                continue
            try:
                done, words = step(remaining, key)
            except Exception as e:
                done, words = False, f"{key}: {type(e).__name__}"
            if words:
                said.append(words)
            if done:
                remaining.pop(key, None)
        left = [key for key, _step in steps if remaining.get(key)]
        if not left:
            self._remove_record()
            if said:
                decky.logger.info("steady wifi: put back after %s (%s)", what, "; ".join(said))
            return {}
        decky.logger.info("steady wifi: put back after %s (%s), not yet: %s", what, "; ".join(said) or "nothing",
                          ", ".join(left))
        return remaining

    def _put_files_back(self, raw: dict, lever: str):
        entries = [entry for entry in raw.get(lever) or () if isinstance(entry, list) and len(entry) == 3]
        if lever == "driver":
            iface = raw.get("iface") if isinstance(raw.get("iface"), str) else ""
            if not self._driver_safe(raw, self._current_network_quietly(iface)):
                return False, "driver power saving: waiting until it's safe"
            entries.reverse()
        elif lever == "pcie":
            entries.sort(key=lambda entry: _restore_rank(entry[0]))
        else:
            entries.reverse()
        restored = 0
        for path, before, wrote in entries:
            try:
                if _read_text(path) == wrote:
                    _write_text(path, before)
                    restored += 1
            except OSError:
                continue
        return True, f"{lever} put back ({restored})" if restored else ""

    def _current_network_quietly(self, iface: str):
        if not iface:
            return None
        bus = _open_bus(self._budget(CALL_SECONDS))
        try:
            return self._current_network(bus, iface, quiet=True)
        except nm_dbus.DBusError:
            return None
        finally:
            bus.close()

    def _put_iw_back(self, raw: dict, _key: str):
        iface = raw.get("iface") if isinstance(raw.get("iface"), str) else ""
        if not iface or self._iw_power(iface) != "off":
            return True, ""
        if self._read_power() == POWER_OFF:
            return True, "radio power saving left off (SteamOS has it off)"
        code, _out, _err = subprocess_util.run_command(["iw", "dev", iface, "set", "power_save", "on"],
                                                       timeout=self._budget(IW_SECONDS))
        return code == 0, "radio power saving on" if code == 0 else ""

    def _put_power_back(self, _raw: dict, _key: str):
        now = self._read_power()
        if not now:
            return False, "power saving not readable yet"
        if now == POWER_OFF:
            return (True, "power saving on") if self._write_power(POWER_ON) else (False, "")
        return True, "power saving already on"

    def _put_scans_back(self, raw: dict, _key: str):
        if not isinstance(raw.get("bgscanBefore"), str):
            return True, ""
        target = self._block_if_same(raw, raw.get("network"))
        if target is None or target[1]["bgscan"] != "":
            return True, "scans already back"
        bus, block = target
        try:
            _set_block(bus, block["network"], bgscan=raw["bgscanBefore"], timeout=self._budget(CALL_SECONDS))
        finally:
            bus.close()
        return True, f"scans '{raw['bgscanBefore']}'"

    def _put_lock_back(self, raw: dict, _key: str):
        lock = raw.get("lock")
        if not isinstance(lock, dict) or lock.get("released"):
            return True, ""
        target = self._block_if_same(raw, lock.get("network"))
        if target is None:
            return True, ""
        bus, block = target
        try:
            if block["bssid"] == lock.get("bssid"):
                _set_block(bus, block["network"], bssid="any", timeout=self._budget(CALL_SECONDS))
                return True, "access point unpinned"
            return True, ""
        finally:
            bus.close()

    def _put_band_back(self, raw: dict, _key: str):
        band = raw.get("band")
        if not isinstance(band, dict) or band.get("released"):
            return True, ""
        target = self._block_if_same(raw, band.get("network"))
        if target is None:
            return True, ""
        bus, block = target
        try:
            if block["freq_list"] == band.get("freqList"):
                _set_block(bus, block["network"], freq_list="", timeout=self._budget(CALL_SECONDS))
                return True, "band let go"
            return True, ""
        finally:
            bus.close()

    def _block_if_same(self, raw: dict, network):
        iface = raw.get("iface")
        if not isinstance(iface, str) or not network:
            return None
        bus = _open_bus(self._budget(CALL_SECONDS))
        try:
            if not _has_owner(bus, WPA, self._budget(CALL_SECONDS)):
                bus.close()
                return None
            path = bus.call(WPA, WPA_PATH, WPA, "GetInterface", "s", (iface,), timeout=self._budget(CALL_SECONDS))[0]
            block = _network_at(bus, path, self._budget(CALL_SECONDS))
        except BaseException:
            bus.close()
            raise
        if block is None or block["network"] != network:
            bus.close()
            return None
        return bus, block

    def _boot_id(self) -> str:
        try:
            return _read_text(self._path("proc/sys/kernel/random/boot_id"))
        except OSError:
            return ""

    def _load_record(self):
        raw = load_json_file(self._record, None)
        if raw is None:
            return None
        if is_newer_schema(raw, CURRENT_SCHEMA_VERSION):
            report_newer_schema(self._record)
            return None
        if not isinstance(raw, dict):
            self._remove_record()
            return None
        return raw

    def _save_record(self, state: dict) -> None:
        try:
            ensure_dir(self._record.parent)
            save_json_file(self._record, state, compact=True)
        except OSError as e:
            decky.logger.warning("steady wifi: couldn't keep the put-back record (%s)", type(e).__name__)

    def _remove_record(self) -> None:
        try:
            os.unlink(self._record)
        except FileNotFoundError:
            pass
        except OSError as e:
            decky.logger.warning("steady wifi: couldn't remove the put-back record (%s)", type(e).__name__)


def _keys_for(levers) -> list:
    keys = {"scans": ["bgscanChanged"], "power": ["powerSaveChanged", "iwPowerChanged"], "pcie": ["pcie"],
            "driver": ["driver"], "buffers": ["buffers"], "lock": ["lock"], "band": ["band"]}
    return [key for lever in levers for key in keys.get(lever, [])]


def _restore_rank(path: str) -> int:
    for rank, tail in enumerate(PCIE_RESTORE):
        if path.endswith("/" + tail):
            return rank
    return len(PCIE_RESTORE)


def _read_text(path) -> str:
    with open(path, encoding="ascii") as handle:
        return handle.read().strip()


def _write_text(path, value: str) -> None:
    with open(path, "w", encoding="ascii") as handle:
        handle.write(value)


def _open_bus(timeout: float = CALL_SECONDS):
    return nm_dbus.Bus().open(timeout=timeout)


def _has_owner(bus, name: str, timeout: float = CALL_SECONDS) -> bool:
    return bool(bus.call(nm_dbus.DBUS, nm_dbus.DBUS_PATH, nm_dbus.DBUS, "NameHasOwner", "s", (name,),
                         timeout=timeout)[0])


def _network_at(bus, path: str, timeout: float = CALL_SECONDS):
    props = bus.get_all(WPA, path, WPA_INTERFACE, timeout=timeout)
    network = props.get("CurrentNetwork", NO_NETWORK)
    if not network or network == NO_NETWORK:
        return None
    block = bus.get(WPA, network, WPA_NETWORK, "Properties", timeout=timeout)
    bssid = _unquote(block.get("bssid")).lower()
    return {
        "path": path,
        "state": props.get("State", ""),
        "network": network,
        "ssid": _unquote(block.get("ssid")),
        "bgscan": _unquote(block.get("bgscan")),
        "mode": _unquote(block.get("mode")) or "0",
        "bssid": "" if bssid in ("", "any") else bssid,
        "freq_list": _unquote(block.get("freq_list")),
        "key_mgmt": _unquote(block.get("key_mgmt")),
        "ieee80211w": _unquote(block.get("ieee80211w")),
    }


def _set_block(bus, network: str, *, timeout: float = CALL_SECONDS, **values) -> None:
    bus.set(WPA, network, WPA_NETWORK, "Properties",
            nm_dbus.Variant("a{sv}", {key: nm_dbus.Variant("s", value) for key, value in values.items()}),
            timeout=timeout)


def _unquote(value) -> str:
    text = value if isinstance(value, str) else ""
    if len(text) >= 2 and text[0] == text[-1] == '"':
        return text[1:-1]
    return text


def _station(bus):
    nm = nm_dbus.NetworkManager(bus)
    found = None
    for path in nm.devices():
        props = nm.device(path)
        if int(props.get("DeviceType", 0)) != nm_dbus.DEVICE_TYPE_WIFI or props.get("Interface") == AP_INTERFACE:
            continue
        if found is None or int(props.get("State", 0)) == 100:
            found = (path, props.get("Interface", ""))
    return found


def _device_type(bus, iface: str) -> int:
    device = nm_dbus.NetworkManager(bus).device_by_interface(iface)
    if not device:
        return 0
    return int(bus.get(nm_dbus.NM, device, nm_dbus.NM_DEVICE, "DeviceType", timeout=CALL_SECONDS))


def _routes():
    try:
        with open("/proc/net/route", encoding="ascii") as routes:
            next(routes, None)
            for line in routes:
                fields = line.split()
                if len(fields) < 8 or fields[1] != "00000000" or fields[7] != "00000000":
                    continue
                if int(fields[3], 16) & 1:
                    yield int(fields[6]), fields[0]
    except (OSError, ValueError):
        return


def _default_route_interface() -> str:
    best = min(_routes(), default=None)
    return best[1] if best is not None else ""


def _has_default_route(iface: str) -> bool:
    return any(name == iface for _metric, name in _routes())


def _clock_gap() -> float:
    return time.clock_gettime(time.CLOCK_BOOTTIME) - time.monotonic()


def _mac(props) -> str:
    return ":".join(f"{byte:02x}" for byte in props.get("BSSID", b""))


def _read_bss(bus, path):
    if not path or path == NO_NETWORK:
        return None
    try:
        props = bus.get_all(WPA, path, WPA_BSS, timeout=CALL_SECONDS)
    except nm_dbus.DBusError:
        return None
    return {
        "bssid": _mac(props),
        "freq": int(props.get("Frequency", 0)),
        "signal": int(props.get("Signal", 0)),
    }


def _bss_table(bus, path) -> list:
    current = bus.get(WPA, path, WPA_INTERFACE, "CurrentBSS", timeout=CALL_SECONDS)
    rows = []
    for bss_path in bus.get(WPA, path, WPA_INTERFACE, "BSSs", timeout=CALL_SECONDS):
        try:
            rows.append((bss_path, bus.get_all(WPA, bss_path, WPA_BSS, timeout=CALL_SECONDS)))
        except nm_dbus.DBusError:
            continue
    ssid = next((bytes(props.get("SSID", b"")) for bss_path, props in rows if bss_path == current), b"")
    return [{
        "bssid": _mac(props),
        "freq": int(props.get("Frequency", 0)),
        "signal": int(props.get("Signal", 0)),
        "age": int(props.get("Age", 0)),
        "current": bss_path == current,
    } for bss_path, props in rows if ssid and bytes(props.get("SSID", b"")) == ssid]


def _band(freq: int) -> int:
    if freq >= 5925:
        return 0
    return 1 if freq >= 4900 else 2


def _band_words(freq: int) -> str:
    return ("6 GHz", "5 GHz", "2.4 GHz")[_band(freq)]


def _pick_access_point(current: dict, rows: list, six_ok: bool, band_up: bool = True) -> dict:
    usable = [row for row in rows if not row["current"] and row["signal"] >= USABLE_SIGNAL
              and row["age"] <= FRESH_BSS_SECONDS and (six_ok or _band(row["freq"]) != 0)
              and (band_up or _band(row["freq"]) == _band(current["freq"]))]
    best_band = min((_band(row["freq"]) for row in usable), default=2)
    if current["signal"] >= STRONG_SIGNAL and _band(current["freq"]) <= best_band:
        return current
    better = [row for row in usable if _band(row["freq"]) < _band(current["freq"])
              or (_band(row["freq"]) == _band(current["freq"]) and row["signal"] >= current["signal"] + STRONGER_BY)]
    if not better:
        return current
    return min(better, key=lambda row: (_band(row["freq"]), -row["signal"]))


def _station_dump(iface: str):
    code, out, _err = subprocess_util.run_command(["iw", "dev", iface, "station", "dump"], timeout=IW_SECONDS)
    if code != 0:
        return None
    rate = signal = None
    for line in out.splitlines():
        words = line.split()
        if line.strip().startswith("rx bitrate:") and len(words) >= 3:
            rate = float(words[2])
        elif line.strip().startswith("signal:") and len(words) >= 2:
            signal = int(words[1])
    return (rate, signal) if rate is not None and signal is not None else None


def _collapsed(rate: float, signal: int, healthy: list) -> bool:
    if len(healthy) < HEALTHY_NEEDED:
        return rate <= UNKNOWN_RATE and signal >= UNKNOWN_SIGNAL
    ordered = sorted(healthy)
    median = ordered[len(ordered) // 2]
    return rate <= COLLAPSED_RATE and rate <= COLLAPSED_SHARE * median and signal >= COLLAPSED_SIGNAL
