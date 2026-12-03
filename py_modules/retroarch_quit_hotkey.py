import os
from pathlib import Path

import decky
import multiplayer_session as session
from services.emulator_login_sync_service import (
    _append_preserving_newline,
    _assert_only_allowed_lines_changed,
    _atomic_write_text,
    _flat_key_of,
)
from services.emulator_service import running

COMBO_KEY = "input_quit_gamepad_combo"
MENU_KEY = "input_menu_toggle_gamepad_combo"
CONFIRM_KEYS = ("quit_press_twice", "confirm_quit")
COMBO_CONFIRM_BROKEN_THROUGH = (1, 22, 2)

COMBOS = {
    "1": (["dpadDown", "y", "l1", "r1"], False),
    "2": (["l3", "r3"], False),
    "3": (["l1", "r1", "menu", "view"], False),
    "4": (["menu", "view"], False),
    "5": (["l3", "r1"], False),
    "6": (["l1", "r1"], False),
    "7": (["menu"], True),
    "8": (["view"], True),
    "9": (["dpadDown", "view"], False),
    "10": (["l2", "r2"], False),
}

CHOICES = [{"value": value, "buttons": buttons, "hold": hold} for value, (buttons, hold) in COMBOS.items()]

SDL_BUTTONS = {
    "0": "a", "1": "b", "2": "x", "3": "y", "4": "view", "6": "menu", "7": "l3", "8": "r3",
    "9": "l1", "10": "r1", "11": "dpadUp", "12": "dpadDown", "13": "dpadLeft", "14": "dpadRight",
    "h0up": "dpadUp", "h0down": "dpadDown", "h0left": "dpadLeft", "h0right": "dpadRight",
}
SDL_AXES = {"+4": "l2", "+5": "r2"}


def _bind(values: dict, name: str):
    button = values.get(f"{name}_btn") or "nul"
    axis = values.get(f"{name}_axis") or "nul"
    if button != "nul":
        return SDL_BUTTONS.get(button)
    if axis != "nul":
        return SDL_AXES.get(axis)
    return ""


def _binds_note(values: dict, name: str):
    if values.get("input_joypad_driver") != "sdl2":
        return None
    exit_button = _bind(values, name)
    enable = _bind(values, "input_enable_hotkey")
    if not exit_button or enable is None:
        return None
    return {"kind": "binds", "buttons": [enable, exit_button] if enable else [exit_button]}


def _confirm(values: dict) -> bool:
    for key in CONFIRM_KEYS:
        word = values.get(key)
        if word in ("true", "1"):
            return True
        if word in ("false", "0"):
            return False
    return True


def _status(values: dict) -> dict:
    value = values.get(COMBO_KEY) or "0"
    known = COMBOS.get(value)
    combo = {"buttons": known[0], "hold": known[1]} if known else None

    others = []
    binds = _binds_note(values, "input_exit_emulator")
    if binds and not (combo and set(binds["buttons"]) == set(combo["buttons"])):
        others.append(binds)
    key = values.get("input_exit_emulator") or "escape"
    if key not in ("nul", "escape"):
        others.append({"kind": "keyboard", "key": key})

    return {"found": True, "value": value, "combo": combo, "confirm": _confirm(values),
            "menu": values.get(MENU_KEY) or "0", "others": others, "choices": CHOICES}


def status(home) -> dict:
    path = session.retroarch(home).cfg_path
    if path is None:
        return {"found": False, "value": "0", "combo": None, "confirm": True, "menu": "0", "others": [], "choices": CHOICES}
    return _status(session.cfg_first_values(path))


def _set_every(text: str, key: str, value: str) -> str:
    lines = text.split("\n")
    line = f'{key} = "{value}"'
    found = False
    for index, old in enumerate(lines):
        if _flat_key_of(old) == key:
            lines[index] = line
            found = True
    if not found:
        _append_preserving_newline(lines, line)
    return "\n".join(lines)


def _write(path: Path, text: str, home) -> None:
    owner = None
    try:
        if os.geteuid() == 0:
            st = Path(home).stat()
            owner = (st.st_uid, st.st_gid)
    except OSError:
        pass
    _atomic_write_text(path, text, owner=owner)


def combo_confirms(version: str) -> bool:
    parts = version.split(".")[:3]
    if len(parts) < 3 or not all(part.isdigit() for part in parts):
        return False
    return tuple(int(part) for part in parts) > COMBO_CONFIRM_BROKEN_THROUGH


def _change(home, changes: dict, told: str, report, clash_key: str = "") -> dict:
    path = session.retroarch(home).cfg_path
    if path is None:
        return {"ok": False, "error": "no_config"}
    if running("retroarch"):
        return {"ok": False, "error": "running"}
    try:
        before = path.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        return {"ok": False, "error": "unreadable"}
    taken = "0"
    if clash_key:
        taken = session.cfg_first_values(path).get(clash_key) or "0"
    if taken != "0" and taken in changes.values():
        return {"ok": False, "error": "same_combo"}
    after = before
    for key, value in changes.items():
        after = _set_every(after, key, value)
    _assert_only_allowed_lines_changed(before, after, lambda line: _flat_key_of(line) in changes or line.strip() == "")
    _write(path, after, home)
    decky.logger.info(told)
    return {"ok": True, **report(session.cfg_first_values(path))}


def set_quit_combo(home, value: str) -> dict:
    if value != "0" and value not in COMBOS:
        return {"ok": False, "error": "unknown_combo"}
    return _change(home, {COMBO_KEY: value}, f'retroarch: quit combo set to "{value}"', _status, MENU_KEY)


def set_quit_confirm(home, on: bool) -> dict:
    path = session.retroarch(home).cfg_path
    values = session.cfg_first_values(path) if path is not None else {}
    keys = [key for key in CONFIRM_KEYS if key in values] or [CONFIRM_KEYS[0]]
    word = "true" if on else "false"
    return _change(home, {key: word for key in keys}, f'retroarch: confirm quit set to "{word}" ({", ".join(keys)})',
                   _status)
