import fcntl
import os
import re
import struct
import time

import decky

SYNC_KEY = "Wii/Press Sync Button"
KEYBOARD_DEVICE = "XInput2/0/Virtual core pointer"
BIND_KEYS = ["F19", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12"]

KEY_CODES = {
    "Escape": 1, "minus": 12, "equal": 13, "BackSpace": 14, "Tab": 15, "Return": 28, "space": 57,
    "bracketleft": 26, "bracketright": 27, "semicolon": 39, "apostrophe": 40, "grave": 41,
    "backslash": 43, "comma": 51, "period": 52, "slash": 53,
    "Shift": 42, "Shift_L": 42, "Shift_R": 54, "Ctrl": 29, "Control_L": 29, "Control_R": 97,
    "Alt": 56, "Alt_L": 56, "Alt_R": 100, "Super_L": 125, "Super_R": 126,
    "Home": 102, "Up": 103, "Prior": 104, "Left": 105, "Right": 106, "End": 107, "Down": 108,
    "Next": 109, "Insert": 110, "Delete": 111,
    "F1": 59, "F2": 60, "F3": 61, "F4": 62, "F5": 63, "F6": 64, "F7": 65, "F8": 66, "F9": 67, "F10": 68,
    "F11": 87, "F12": 88, "F19": 189,
}
KEY_CODES.update({str(digit): 2 + (digit - 1) % 10 for digit in range(10)})
KEY_CODES.update({letter: code for letter, code in zip("qwertyuiop", range(16, 26), strict=True)})
KEY_CODES.update({letter: code for letter, code in zip("asdfghjkl", range(30, 39), strict=True)})
KEY_CODES.update({letter: code for letter, code in zip("zxcvbnm", range(44, 51), strict=True)})

UI_SET_EVBIT = 0x40045564
UI_SET_KEYBIT = 0x40045565
UI_DEV_CREATE = 0x5501
UI_DEV_DESTROY = 0x5502
EV_SYN = 0
EV_KEY = 1


def read_section(path, wanted):
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return None
    return _section(text, wanted)


def _section(text, wanted):
    values = {}
    section = ""
    for line in text.splitlines():
        stripped = line.strip()
        if stripped.startswith("[") and stripped.endswith("]"):
            section = stripped[1:-1]
        elif section == wanted and "=" in stripped:
            name, _, value = stripped.partition("=")
            values[name.strip()] = value.strip()
    return values


def _parts(expression):
    inner = expression
    combo = re.fullmatch(r"@\((.*)\)", expression)
    if combo:
        inner = combo.group(1)
    names = []
    for part in inner.split("+"):
        part = part.strip()
        quoted = re.fullmatch(r"`([^`]*)`", part)
        if quoted:
            part = quoted.group(1)
        elif not re.fullmatch(r"[A-Za-z0-9_]+", part):
            return None
        names.append(part)
    return names or None


def sync_binding(text):
    return _binding(_section(text, "Hotkeys") if text is not None else None)


def _binding(values):
    if values is None:
        return {"state": "nofile", "label": "", "codes": []}
    expression = values.get(SYNC_KEY, "")
    if not expression:
        return {"state": "unbound", "label": "", "codes": []}
    device = values.get("Device", "")
    names = _parts(expression)
    codes = []
    labels = []
    for name in names or []:
        owner, _, key = name.rpartition(":")
        if not (owner or device).startswith("XInput2/") or key not in KEY_CODES:
            return {"state": "other", "label": expression, "codes": []}
        codes.append(KEY_CODES[key])
        labels.append(key)
    if not codes:
        return {"state": "other", "label": expression, "codes": []}
    return {"state": "key", "label": "+".join(labels), "codes": codes}


def _keyboard_names(expression, device):
    names = set()
    for quoted, bare in re.findall(r"`([^`]*)`|([A-Za-z0-9_]+)", expression):
        owner, _, key = (quoted or bare).rpartition(":")
        if (owner or device).startswith("XInput2/"):
            names.add(key)
    return names


def _keyboard_bindings(values):
    device = values.get("Device", "")
    return {name: _keyboard_names(expression, device) for name, expression in values.items() if name != "Device"}


def _free_key(values):
    used = set().union(*_keyboard_bindings(values).values())
    for key in BIND_KEYS:
        if key not in used:
            return key
    return None


def _clash(values, binding):
    if binding["state"] != "key":
        return []
    keys = set(binding["label"].split("+"))
    return sorted(name for name, names in _keyboard_bindings(values).items() if name != SYNC_KEY and names == keys)


def sync_summary(text):
    values = _section(text, "Hotkeys") if text is not None else None
    binding = _binding(values)
    state = binding["state"]
    clash = _clash(values, binding) if values is not None else []
    if state in ("unbound", "other"):
        state = "session" if _free_key(values) else "nokey"
    elif clash:
        state = "session" if _free_key(values) else "clash"
    return {"state": state, "label": binding["label"] if binding["state"] == "key" else "",
            "clash": [name.rpartition("/")[2] for name in clash]}


def session_bind(text):
    values = _section(text, "Hotkeys")
    binding = _binding(values)
    if binding["state"] == "unbound":
        theirs = ""
    elif binding["state"] == "other" or _clash(values, binding):
        theirs = values[SYNC_KEY]
    else:
        return None
    key = _free_key(values)
    if key is None:
        return None
    ours = binding_for(key)
    value = "({}) | {}".format(theirs, ours) if theirs else ours
    return {"was": _line(text, SYNC_KEY), "now": "{} = {}".format(SYNC_KEY, value), "key": key}


def _line(text, wanted):
    section = ""
    for line in text.splitlines():
        stripped = line.strip()
        if stripped.startswith("[") and stripped.endswith("]"):
            section = stripped[1:-1]
        elif section == "Hotkeys" and stripped.partition("=")[0].strip() == wanted:
            return line
    return None


def swap_line(text, find, put):
    lines = text.splitlines(keepends=True)
    section = ""
    for index, line in enumerate(lines):
        bare = line.rstrip("\r\n")
        stripped = bare.strip()
        if stripped.startswith("[") and stripped.endswith("]"):
            section = stripped[1:-1]
            if section == "Hotkeys" and find is None:
                if bare == line:
                    lines[index] = line + "\n"
                lines.insert(index + 1, put + "\n")
                return "".join(lines)
        elif section == "Hotkeys" and find is not None and bare == find:
            if put is None:
                del lines[index]
            else:
                lines[index] = put + line[len(bare):]
            return "".join(lines)
    return None


def binding_for(key):
    return "`{}:{}`".format(KEYBOARD_DEVICE, key)


def press(codes, *, settle=1.0, hold=0.5):
    fd = os.open("/dev/uinput", os.O_WRONLY | os.O_NONBLOCK)
    try:
        fcntl.ioctl(fd, UI_SET_EVBIT, EV_KEY)
        for code in codes:
            fcntl.ioctl(fd, UI_SET_KEYBIT, code)
        os.write(fd, struct.pack("80sHHHHI", b"CheevoDeck Sync", 0x06, 0x1, 0x1, 1, 0) + b"\0" * (4 * 64 * 4))
        fcntl.ioctl(fd, UI_DEV_CREATE)
        try:
            time.sleep(settle)
            for code in codes:
                _event(fd, EV_KEY, code, 1)
            _event(fd, EV_SYN, 0, 0)
            time.sleep(hold)
            for code in reversed(codes):
                _event(fd, EV_KEY, code, 0)
            _event(fd, EV_SYN, 0, 0)
            time.sleep(0.2)
        finally:
            fcntl.ioctl(fd, UI_DEV_DESTROY)
    finally:
        os.close(fd)
    decky.logger.info("dolphin sync: pressed key codes %s", codes)


def _event(fd, kind, code, value):
    os.write(fd, struct.pack("llHHi", 0, 0, kind, code, value))
