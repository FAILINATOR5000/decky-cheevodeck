from pathlib import Path

import decky
import subprocess_util

USB_DEVICES = Path("/sys/bus/usb/devices")
UDEV_DATA = Path("/run/udev/data")
RULES_FILE = Path("/etc/udev/rules.d/52-cheevodeck-bluetooth.rules")
UDEVADM = "/usr/bin/udevadm"
RADIO_INTERFACE = ("e0", "01", "01")
UNSUPPORTED = {("13d3", "3553")}
RULE = 'SUBSYSTEM=="usb", ATTR{{idVendor}}=="{vid}", ATTR{{idProduct}}=="{pid}", TAG+="uaccess"'


def _read(path):
    try:
        return path.read_text(encoding="utf-8", errors="replace").strip()
    except OSError:
        return ""


def usb_adapters():
    return [adapter for adapter in _scan() if (adapter["vid"], adapter["pid"]) not in UNSUPPORTED]


def _scan():
    try:
        entries = sorted(USB_DEVICES.iterdir())
    except OSError:
        return []
    found = {}
    for entry in entries:
        if ":" not in entry.name:
            continue
        triple = tuple(_read(entry / name) for name in ("bInterfaceClass", "bInterfaceSubClass", "bInterfaceProtocol"))
        if triple != RADIO_INTERFACE:
            continue
        device = USB_DEVICES / entry.name.split(":")[0]
        if device.name in found:
            continue
        vid, pid, dev = _read(device / "idVendor"), _read(device / "idProduct"), _read(device / "dev")
        if vid and pid and dev:
            found[device.name] = {"vid": vid, "pid": pid, "dev": dev, "path": device}
    return list(found.values())


def has_access(adapter):
    lines = _read(UDEV_DATA / "c{}".format(adapter["dev"])).splitlines()
    return "Q:uaccess" in lines or "G:uaccess" in lines


def ensure_access():
    adapters = usb_adapters()
    usable = [adapter for adapter in adapters if has_access(adapter)]
    missing = [adapter for adapter in adapters if adapter not in usable]
    if not missing:
        return usable
    rules = set(_read(RULES_FILE).splitlines())
    rules.update(RULE.format(vid=adapter["vid"], pid=adapter["pid"]) for adapter in missing)
    try:
        RULES_FILE.write_text("".join(line + "\n" for line in sorted(rules) if line), encoding="utf-8")
    except OSError as exc:
        decky.logger.warning("bluetooth: couldn't write %s (%s)", RULES_FILE, exc)
        return usable
    subprocess_util.run_command([UDEVADM, "control", "--reload-rules"], timeout=10)
    for adapter in missing:
        subprocess_util.run_command([UDEVADM, "trigger", "--action=change", "--settle", str(adapter["path"])],
                                    timeout=10)
    granted = [adapter for adapter in missing if has_access(adapter)]
    for adapter in missing:
        decky.logger.info("bluetooth: gave the user access to adapter %s:%s (%s)", adapter["vid"], adapter["pid"],
                          "ok" if adapter in granted else "still no access")
    return usable + granted


def stale_choice(vid, pid):
    try:
        vid, pid = int(vid), int(pid)
    except (TypeError, ValueError):
        return False
    if vid < 0 or pid < 0:
        return False
    return not any(int(adapter["vid"], 16) == vid and int(adapter["pid"], 16) == pid for adapter in _scan())
