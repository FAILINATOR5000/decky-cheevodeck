import re
import threading

TAP_PADS = {
    ("port1", "usual"): ((1, "Pad3"), (2, "Pad4"), (3, "Pad5")),
    ("port1", "paired"): ((2, "Pad3"), (3, "Pad4")),
    ("port2", "usual"): ((2, "Pad6"), (3, "Pad7")),
    ("port2", "paired"): ((2, "Pad6"), (3, "Pad7")),
}

PORTS = ("port1", "port2")

PCSX2 = "pcsx2"
DUCKSTATION = "duckstation"
EMULATORS = (PCSX2, DUCKSTATION)

_DUCKSTATION_MODES = {"port1": "Port1Only", "port2": "Port2Only"}

INI_LOCK = threading.Lock()

_HEADER = re.compile(r"^\s*\[([^\]]*)\]\s*$")


def ini_files(home, emulator: str) -> tuple:
    if emulator == PCSX2:
        return (home / ".config/PCSX2/inis/PCSX2.ini",
                home / ".var/app/net.pcsx2.PCSX2/config/PCSX2/inis/PCSX2.ini")
    return (home / ".local/share/duckstation/settings.ini",
            home / ".var/app/org.duckstation.DuckStation/config/duckstation/settings.ini")


def ini_file(home, emulator: str, install: str):
    native, flatpak = ini_files(home, emulator)
    if install == "flatpak":
        return flatpak
    if install == "appimage":
        return native
    return next((path for path in (native, flatpak) if path.is_file()), None)


def _sections(text: str) -> list:
    found = [["", None, []]]
    for line in text.splitlines():
        header = _HEADER.match(line)
        if header:
            found.append([header.group(1), line, []])
        else:
            found[-1][2].append(line)
    return found


def _join(sections: list, trailing: bool) -> str:
    lines = []
    for _name, header, body in sections:
        if header is not None:
            lines.append(header)
        lines.extend(body)
    text = "\n".join(lines)
    return text + "\n" if trailing and text else text


def pairs(lines) -> dict:
    found = {}
    for line in lines or ():
        stripped = line.strip()
        if not stripped or stripped[0] in ";#":
            continue
        key, sep, value = stripped.partition("=")
        if sep:
            found[key.strip()] = value.strip()
    return found


def section(text: str, name: str):
    for found, header, body in _sections(text):
        if header is not None and found == name:
            return body
    return None


def _set_key(body, key: str, value: str) -> list:
    body = list(body or [])
    for index, line in enumerate(body):
        found, sep, _rest = line.strip().partition("=")
        if sep and found.strip() == key:
            body[index] = f"{key} = {value}"
            return body
    end = len(body)
    while end and not body[end - 1].strip():
        end -= 1
    body.insert(end, f"{key} = {value}")
    return body


def _trailing_blanks(body) -> list:
    body = list(body or [])
    end = len(body)
    while end and not body[end - 1].strip():
        end -= 1
    return body[end:]


def multitap_plan(text: str, emulator: str, adapter: str, order: str = "usual") -> dict:
    bodies = {name: body for name, header, body in _sections(text) if header is not None}
    edits = []
    if emulator == PCSX2:
        key = "MultitapPort1" if adapter == "port1" else "MultitapPort2"
        body = bodies.get("Pad")
        if pairs(body).get(key, "").lower() != "true":
            edits.append(("Pad", body, _set_key(body, key, "true")))
    else:
        body = bodies.get("ControllerPorts")
        mode = pairs(body).get("MultitapMode", "Disabled")
        if mode not in (_DUCKSTATION_MODES[adapter], "BothPorts"):
            wanted = "BothPorts" if mode in _DUCKSTATION_MODES.values() else _DUCKSTATION_MODES[adapter]
            edits.append(("ControllerPorts", body, _set_key(body, "MultitapMode", wanted)))
    source = [line for line in bodies.get("Pad1") or () if "=" in line and line.strip()[:1] not in (";", "#")]
    bound = any("SDL-0/" in line for line in source)
    filled, kept, missing = [], [], []
    for slot, name in TAP_PADS[(adapter, order)]:
        body = bodies.get(name)
        if _bound_to(body, slot):
            kept.append(name)
            continue
        if not bound:
            missing.append(name)
            continue
        copied = [line.replace("SDL-0/", f"SDL-{slot}/") for line in source]
        edits.append((name, body, copied + _trailing_blanks(body)))
        filled.append(name)
    return {"edits": edits, "filled": filled, "kept": kept, "missing": missing}


def _bound_to(body, slot: int) -> bool:
    values = pairs(body)
    if values.get("Type", "None") == "None":
        return False
    return set(re.findall(r"SDL-(\d+)/", " ".join(values.values()))) == {str(slot)}


def apply_edits(text: str, edits) -> str:
    sections = _sections(text)
    wanted = {name: now for name, _was, now in edits}
    for entry in sections:
        if entry[1] is not None and entry[0] in wanted:
            entry[2] = list(wanted.pop(entry[0]))
    for name, now in wanted.items():
        sections.append([name, f"[{name}]", list(now)])
    return _join(sections, text.endswith("\n") or not text)


def put_back(text: str, edits) -> tuple:
    sections = _sections(text)
    done, left = [], []
    for name, was, now in edits:
        entry = next((found for found in sections if found[1] is not None and found[0] == name), None)
        if entry is None:
            if was is None:
                done.append(name)
            else:
                left.append(name)
            continue
        current = pairs(entry[2])
        if any(current.get(key) != value for key, value in pairs(now).items()):
            left.append(name)
            continue
        if was is None:
            sections.remove(entry)
        else:
            entry[2] = list(was)
        done.append(name)
    return _join(sections, text.endswith("\n")), done, left


def game_controller_settings(home, emulator: str, install: str) -> list:
    config = ini_file(home, emulator, install)
    if config is None:
        return []
    folder = config.parent.parent / "gamesettings" if emulator == PCSX2 else config.parent / "gamesettings"
    found = []
    try:
        names = sorted(folder.glob("*.ini"))
    except OSError:
        return []
    for path in names:
        try:
            text = path.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        for line in text.splitlines():
            key, sep, value = line.partition("=")
            if sep and key.strip() == "UseGameSettingsForController" and value.strip().lower() == "true":
                found.append(path.name)
                break
    return found
