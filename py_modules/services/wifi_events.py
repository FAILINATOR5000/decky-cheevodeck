import queue
import threading
import time

import decky
import nm_dbus
import subprocess_util
from services.steady_wifi import (
    AP_MODE,
    CALL_SECONDS,
    NO_NETWORK,
    WPA,
    WPA_INTERFACE,
    WPA_NETWORK,
    WPA_PATH,
    _default_route_interface,
    _has_owner,
    _unquote,
)

WPA_BSS = "fi.w1.wpa_supplicant1.BSS"
CONNECTED = "completed"
DOWN_STATES = ("disconnected", "inactive", "interface_disabled")

LINES_PER_ROUND = 20
LINGER_SECONDS = 120
JOURNAL_SECONDS = 2
JOURNAL_LINES = 200
REASON_SECONDS = 2

MOVE_GAP_SECONDS = 60
MOVE_MIN_SIGNAL = -75
MOVE_CHANNELS = 2
SCAN_WAIT_SECONDS = 1.0
FRESH_SECONDS = 2

REASONS = {
    1: "unspecified",
    2: "authentication expired",
    3: "left the network",
    4: "idle too long",
    5: "access point too busy",
    6: "not authenticated",
    7: "not associated",
    8: "left the access point",
    15: "handshake timed out",
    34: "too many lost frames",
}


class WifiEvents:
    def __init__(self, *, debug_on):
        self._debug_on = debug_on
        self._lock = threading.Lock()
        self._watch = None
        self._last_drop = 0.0
        self._last_move = 0.0
        self._hotspot = None

    def set_hotspot(self, hotspot) -> None:
        self._hotspot = hotspot

    @property
    def active(self) -> bool:
        watch = self._watch
        return watch is not None and not watch.ending.is_set()

    def start_round(self) -> None:
        with self._lock:
            if self._watch is not None:
                self._watch.stop.set()
                self._watch.events.put(None)
            watch = _Watch()
            self._watch = watch
        threading.Thread(target=self._run, args=(watch,), name="wifi-events", daemon=True).start()

    def end_round(self) -> None:
        with self._lock:
            watch = self._watch
        if watch is not None and not watch.ending.is_set():
            watch.ending.set()
            watch.events.put(None)

    def dropped_since(self, when: float) -> bool:
        return self._last_drop > 0 and self._last_drop >= when

    def _debug(self, message: str, *args) -> None:
        try:
            on = self._debug_on()
        except Exception:
            on = False
        if on:
            decky.logger.info("wifi: " + message, *args)

    def _run(self, watch) -> None:
        bus = None
        try:
            bus = nm_dbus.Bus(on_signal=lambda message: _queue_signal(watch, message)).open(timeout=CALL_SECONDS)
            if not self._begin(watch, bus):
                return
            self._follow(watch, bus)
        except Exception as e:
            decky.logger.warning("wifi: stopped watching (%s)", type(e).__name__)
        finally:
            if bus is not None:
                bus.close()
            with self._lock:
                if self._watch is watch:
                    self._watch = None

    def _begin(self, watch, bus) -> bool:
        iface = _default_route_interface()
        if not iface:
            self._debug("not watched this round (no network)")
            return False
        device = nm_dbus.NetworkManager(bus).device_by_interface(iface)
        kind = bus.get(nm_dbus.NM, device, nm_dbus.NM_DEVICE, "DeviceType", timeout=CALL_SECONDS) if device else 0
        if int(kind) != nm_dbus.DEVICE_TYPE_WIFI:
            self._debug("not watched this round (not on Wi-Fi, %s)", iface)
            return False
        if not _has_owner(bus, WPA):
            self._debug("not watched this round (no wpa_supplicant)")
            return False
        watch.path = bus.call(WPA, WPA_PATH, WPA, "GetInterface", "s", (iface,), timeout=CALL_SECONDS)[0]
        props = bus.get_all(WPA, watch.path, WPA_INTERFACE, timeout=CALL_SECONDS)
        network = props.get("CurrentNetwork", NO_NETWORK)
        if network and network != NO_NETWORK:
            mode = bus.get(WPA, network, WPA_NETWORK, "Properties", timeout=CALL_SECONDS).get("mode")
            if (_unquote(mode) or "0") == AP_MODE:
                self._debug("not watched this round (this device is the hotspot)")
                return False
        watch.iface = iface
        _subscribe(bus, watch.path)
        bus.add_match(f"type='signal',sender='{WPA}',interface='{WPA}',path='{WPA_PATH}'")
        watch.state = props.get("State", "")
        watch.network = network if network != NO_NETWORK else ""
        watch.bss = _read_bss(bus, props.get("CurrentBSS", NO_NETWORK))
        watch.journal_from = time.time()
        if watch.state == CONNECTED and watch.bss is not None:
            self._say(watch, "wifi: on %s, signal %s dBm", _where(watch.bss), watch.bss["signal"])
        else:
            self._say(watch, "wifi: not connected at the start of the round (%s)", watch.state or "unknown")
        return True

    def _follow(self, watch, bus) -> None:
        linger_until = 0.0
        while not watch.stop.is_set():
            if watch.ending.is_set():
                if watch.left_at is None or not watch.dropped:
                    return
                if not linger_until:
                    linger_until = time.monotonic() + LINGER_SECONDS
                if time.monotonic() >= linger_until:
                    return
            try:
                item = watch.events.get(timeout=1.0 if linger_until else None)
            except queue.Empty:
                continue
            if item is None:
                continue
            if bus.closed:
                return
            arrived, changed = item
            self._take(watch, bus, changed, arrived)

    def _take(self, watch, bus, changed: dict, arrived: float = 0.0) -> None:
        now = arrived or time.monotonic()
        if "_interface" in changed:
            changed = self._follow_interface(watch, bus, changed["_interface"])
            if changed is None:
                return
        state = changed.get("State", watch.state)
        if "DisconnectReason" in changed and state == CONNECTED and watch.state == CONNECTED:
            watch.reason, watch.reason_at = changed["DisconnectReason"], now
        recent = watch.reason_at and now - watch.reason_at <= REASON_SECONDS
        before = watch.bss
        if watch.state == CONNECTED and state != CONNECTED:
            watch.left_at = now
            watch.left_bss = before
            watch.dropped = False
            watch.network_changed = False
        network = changed.get("CurrentNetwork", NO_NETWORK)
        if network and network != NO_NETWORK:
            if watch.network and network != watch.network:
                watch.network_changed = True
            watch.network = network
        down = state in DOWN_STATES or "DisconnectReason" in changed or recent
        if watch.left_at is not None and not watch.dropped and down:
            watch.dropped = True
            self._last_drop = now
            reason = changed.get("DisconnectReason")
            if reason is None and recent:
                reason = watch.reason
            if changed.get("_removed"):
                self._say(watch, "wifi: disconnected (Wi-Fi turned off or reset)")
            else:
                if reason is None:
                    try:
                        reason = bus.get(WPA, watch.path, WPA_INTERFACE, "DisconnectReason", timeout=CALL_SECONDS)
                    except nm_dbus.DBusError:
                        reason = None
                self._say(watch, "wifi: disconnected (reason %s)", _reason_words(reason))
            watch.reason_at = 0.0
            self._steering(watch)
        if "CurrentBSS" in changed:
            watch.bss = _read_bss(bus, changed["CurrentBSS"]) or watch.bss
        if state == CONNECTED and watch.state != CONNECTED and watch.left_at is not None:
            self._returned(watch, now)
        elif state == CONNECTED and watch.state == CONNECTED and _bssid(watch.bss) != _bssid(before):
            self._say(watch, "wifi: moved to %s", _where(watch.bss))
            self._steering(watch)
        watch.state = state
        if changed.get("BSSTMStatus", 0) != 0 and state == CONNECTED and not watch.ending.is_set():
            self._move_away(watch, bus)

    def _move_away(self, watch, bus) -> None:
        now = time.monotonic()
        if self._last_move and now - self._last_move < MOVE_GAP_SECONDS:
            return
        self._last_move = now
        if self._hotspot is not None and self._hotspot.status()["state"] == "host":
            self._say(watch, "wifi: the router asked this device to move without saying where, "
                             "staying for the Offline Hotspot")
            return
        try:
            channels = []
            for bss in _alternatives(bus, watch.path):
                if bss["freq"] not in channels and len(channels) < MOVE_CHANNELS:
                    channels.append(bss["freq"])
            target = None
            if channels:
                watch.scanned.clear()
                options = {
                    "Type": nm_dbus.Variant("s", "passive"),
                    "Channels": nm_dbus.Variant("a(uu)", [(freq, 0) for freq in channels]),
                    "AllowRoam": nm_dbus.Variant("b", False),
                }
                bus.call(WPA, watch.path, WPA_INTERFACE, "Scan", "a{sv}", (options,), timeout=CALL_SECONDS)
                watch.scanned.wait(SCAN_WAIT_SECONDS)
                for bss in _alternatives(bus, watch.path):
                    if bss["age"] <= FRESH_SECONDS:
                        target = bss
                        break
            if target is None:
                self._say(watch, "wifi: the router asked this device to move without saying where, "
                                 "and no other access point is in reach")
                return
            bus.call(WPA, watch.path, WPA_INTERFACE, "Roam", "s", (target["bssid"],), timeout=CALL_SECONDS)
            self._say(watch, "wifi: the router asked this device to move without saying where, moving to %s itself",
                      _where(target))
        except nm_dbus.DBusError as e:
            self._say(watch, "wifi: couldn't move to another access point (%s)", e.name)

    def _follow_interface(self, watch, bus, path: str):
        watch.path = path
        watch.network = ""
        try:
            _subscribe(bus, path)
            props = bus.get_all(WPA, path, WPA_INTERFACE, timeout=CALL_SECONDS)
        except nm_dbus.DBusError as e:
            self._debug("lost track of wpa_supplicant's interface (%s)", e)
            return None
        return {"State": props.get("State", ""), "CurrentBSS": props.get("CurrentBSS", NO_NETWORK),
                "CurrentNetwork": props.get("CurrentNetwork", NO_NETWORK)}

    def _returned(self, watch, now: float) -> None:
        was, bss = watch.left_bss, watch.bss
        watch.left_at, left_at = None, watch.left_at
        if bss is None:
            return
        notes = []
        if was is not None and bss["bssid"] != was["bssid"]:
            notes.append("a different access point")
        if was is not None and bss["freq"] != was["freq"]:
            notes.append("another channel")
        if watch.network_changed:
            notes.append("another network")
        if watch.dropped:
            self._say(watch, "wifi: back after %.1f s on %s%s", now - left_at, _where(bss),
                      "".join(", " + note for note in notes))
        elif notes:
            self._say(watch, "wifi: moved to %s after %.1f s", _where(bss), now - left_at)
        else:
            return
        self._steering(watch)

    def _steering(self, watch) -> None:
        argv = ["journalctl", "_COMM=wpa_supplicant", "-o", "cat", "-q", "--no-pager", "--show-cursor",
                "-n", str(JOURNAL_LINES)]
        argv += ["--after-cursor", watch.cursor] if watch.cursor else ["--since", f"@{int(watch.journal_from)}"]
        code, out, _err = subprocess_util.run_command(argv, timeout=JOURNAL_SECONDS)
        if code != 0:
            self._debug("couldn't read wpa_supplicant's log (exit %s)", code)
            return
        empty, offered, imminent = 0, 0, False
        for line in out.splitlines():
            if line.startswith("-- cursor: "):
                watch.cursor = line[len("-- cursor: "):].strip()
            elif "WNM: BSS Transition Management Request did not include candidates" in line:
                empty += 1
            elif "WNM: Preferred List Available" in line:
                offered += 1
            elif "Disassociation Imminent" in line:
                imminent = True
        if not empty and not offered:
            return
        if empty and offered:
            what = f"{empty + offered} requests, {empty} with no candidates"
        elif empty:
            what = "no candidates" if empty == 1 else f"{empty} requests, no candidates"
        else:
            what = "with candidates" if offered == 1 else f"{offered} requests, with candidates"
        self._say(watch, "wifi: the router asked this device to move first (BTM, %s%s)", what,
                  ", disassociation imminent" if imminent else "")

    def _say(self, watch, message: str, *args) -> None:
        watch.lines += 1
        if watch.lines <= LINES_PER_ROUND:
            decky.logger.info(message, *args)
        elif watch.lines == LINES_PER_ROUND + 1:
            decky.logger.info("wifi: more events, not logged")


class _Watch:
    def __init__(self):
        self.stop = threading.Event()
        self.ending = threading.Event()
        self.events = queue.SimpleQueue()
        self.path = ""
        self.state = ""
        self.network = ""
        self.network_changed = False
        self.bss = None
        self.left_bss = None
        self.left_at = None
        self.dropped = False
        self.lines = 0
        self.journal_from = 0.0
        self.cursor = ""
        self.iface = ""
        self.reason = None
        self.reason_at = 0.0
        self.scanned = threading.Event()


def _queue_signal(watch, message) -> None:
    now = time.monotonic()
    if message.member == "InterfaceRemoved":
        if message.body and message.body[0] == watch.path:
            watch.events.put((now, {"State": "interface_disabled", "_removed": True}))
        return
    if message.member == "InterfaceAdded":
        if len(message.body) >= 2 and isinstance(message.body[1], dict) and message.body[1].get("Ifname") == watch.iface:
            watch.events.put((now, {"_interface": message.body[0]}))
        return
    if message.member == "ScanDone":
        watch.scanned.set()
        return
    if message.member != "PropertiesChanged" or len(message.body) < 2 or message.body[0] != WPA_INTERFACE:
        return
    changed = message.body[1]
    if isinstance(changed, dict) and any(key in changed for key in
                                         ("State", "CurrentBSS", "CurrentNetwork", "DisconnectReason",
                                          "BSSTMStatus")):
        watch.events.put((now, changed))


def _subscribe(bus, path: str) -> None:
    bus.add_match(f"type='signal',sender='{WPA}',interface='{nm_dbus.PROPERTIES}',"
                  f"member='PropertiesChanged',path='{path}',arg0='{WPA_INTERFACE}'")
    bus.add_match(f"type='signal',sender='{WPA}',interface='{WPA_INTERFACE}',member='ScanDone',path='{path}'")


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


def _alternatives(bus, path) -> list:
    current = bus.get(WPA, path, WPA_INTERFACE, "CurrentBSS", timeout=CALL_SECONDS)
    rows = []
    for bss_path in bus.get(WPA, path, WPA_INTERFACE, "BSSs", timeout=CALL_SECONDS):
        try:
            rows.append((bss_path, bus.get_all(WPA, bss_path, WPA_BSS, timeout=CALL_SECONDS)))
        except nm_dbus.DBusError:
            continue
    ssid = b""
    for bss_path, props in rows:
        if bss_path == current:
            ssid = bytes(props.get("SSID", b""))
    found = []
    for bss_path, props in rows:
        signal = int(props.get("Signal", 0))
        if not ssid or bss_path == current or bytes(props.get("SSID", b"")) != ssid or signal < MOVE_MIN_SIGNAL:
            continue
        found.append({
            "bssid": _mac(props),
            "freq": int(props.get("Frequency", 0)),
            "signal": signal,
            "age": int(props.get("Age", 0)),
        })
    found.sort(key=lambda bss: (bss["freq"] < 4900, -bss["signal"]))
    return found


def _mac(props) -> str:
    return ":".join(f"{byte:02x}" for byte in props.get("BSSID", b""))


def _bssid(bss) -> str:
    return bss["bssid"] if bss is not None else ""


def _where(bss) -> str:
    freq = bss["freq"]
    if freq == 5935:
        band, channel = "6 GHz", 2
    elif freq > 5935:
        band, channel = "6 GHz", (freq - 5950) // 5
    elif freq >= 4900:
        band, channel = "5 GHz", (freq - 5000) // 5
    elif freq == 2484:
        band, channel = "2.4 GHz", 14
    else:
        band, channel = "2.4 GHz", (freq - 2407) // 5
    return f"{band} {freq} MHz ch {channel}, access point ..{bss['bssid'][-8:]}"


def _reason_words(reason) -> str:
    try:
        code = int(reason)
    except (TypeError, ValueError):
        return "unknown"
    if code == 0:
        return "0, none given"
    name = REASONS.get(abs(code))
    text = f"{abs(code)}, {name}" if name else str(abs(code))
    return text + ", from this device" if code < 0 else text
