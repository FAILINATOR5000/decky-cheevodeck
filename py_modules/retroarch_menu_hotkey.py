import multiplayer_session as session
from retroarch_quit_hotkey import CHOICES, COMBO_KEY, COMBOS, MENU_KEY, _binds_note, _change

DEFAULT_KEY = "f1"


def _status(values: dict) -> dict:
    value = values.get(MENU_KEY) or "0"
    known = COMBOS.get(value)
    others = []
    binds = _binds_note(values, "input_menu_toggle")
    if binds and not (known and set(binds["buttons"]) == set(known[0])):
        others.append(binds)
    key = values.get("input_menu_toggle") or DEFAULT_KEY
    if key not in ("nul", DEFAULT_KEY):
        others.append({"kind": "keyboard", "key": key})
    return {"found": True, "value": value, "quit": values.get(COMBO_KEY) or "0", "others": others, "choices": CHOICES}


def status(home) -> dict:
    path = session.retroarch(home).cfg_path
    if path is None:
        return {"found": False, "value": "0", "quit": "0", "others": [], "choices": CHOICES}
    return _status(session.cfg_first_values(path))


def set_menu_combo(home, value: str) -> dict:
    if value != "0" and value not in COMBOS:
        return {"ok": False, "error": "unknown_combo"}
    return _change(home, {MENU_KEY: value}, f'retroarch: menu combo set to "{value}"', _status, COMBO_KEY)
