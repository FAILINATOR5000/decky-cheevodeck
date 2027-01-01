import copy
import os
import re
import threading
from pathlib import Path

import decky
from multiplayer_protocol import is_ulid
from multiplayer_session import CHECK_FRAMES, DEFAULT_CHECK_FRAMES, SWAP_CHOICES, STICK_CHOICES, STREAM_BITRATES
from play_picks_store import clean_pick
from utils import (
    NewerSchemaFile,
    ensure_dir,
    is_game_id,
    is_newer_schema,
    is_real_dir,
    keep_game_id,
    load_json_file,
    read_store_file,
    refuse_newer_file,
    report_newer_schema,
    save_json_file,
)

CURRENT_SCHEMA_VERSION = 1
FOLDER = "multiplayer_game_options"
EDEN_FILE = "eden.json"
XBOX_FILE = "xemu.json"
ADAPTERS = ("auto", "team", "4way", "port1", "port2", "off")
VERSION_HASH = re.compile(r"[0-9a-f]{32}")
SHADER_CHOICES = ("", "on", "off")
SHADER_KEYS = ("video_shader_enable", "video_filter", "video_smooth")
PRESET_HASH = re.compile(r"[0-9a-f]{64}")
EDEN_USER = re.compile(r"[0-9A-F]{32}")
SHADER_RECORD_PATHS = 64
DEFAULTS = {
    "pick": None,
    "checkFrames": DEFAULT_CHECK_FRAMES,
    "share": False,
    "adapter": "auto",
    "playAdapter": "auto",
    "watch": False,
    "bitrate": 0,
    "stickDpad": "",
    "faceSwap": "",
    "streamStickDpad": "on",
    "streamFaceSwap": "",
    "dolphinFakeHdr": "",
    "streamDolphinFakeHdr": "",
    "retroarchShaders": "",
    "retroarchShaderRecord": {},
    "retroarchOffBilinear": "",
    "version": "",
    "disc": "",
    "skipBootLogo": "",
    "builtInLast": "",
    "motionControls": "",
    "edenProfile": "",
    "xboxWide": "",
    "xboxStretch": "",
}


def clean_option(key: str, value):
    if key == "pick":
        return clean_pick(value)
    if key == "checkFrames":
        return value if type(value) is int and value in CHECK_FRAMES else None
    if key in ("adapter", "playAdapter"):
        return value if value in ADAPTERS else None
    if key == "bitrate":
        return value if type(value) is int and value in STREAM_BITRATES else None
    if key in ("share", "watch"):
        return value if type(value) is bool else None
    if key in ("stickDpad", "streamStickDpad"):
        return value if value in STICK_CHOICES else None
    if key in ("faceSwap", "streamFaceSwap"):
        return value if value in SWAP_CHOICES else None
    if key in ("dolphinFakeHdr", "streamDolphinFakeHdr", "skipBootLogo", "builtInLast", "motionControls", "xboxStretch"):
        return value if value in ("", "on") else None
    if key == "version":
        return value if isinstance(value, str) and (value == "" or VERSION_HASH.fullmatch(value)) else None
    if key == "edenProfile":
        return value if isinstance(value, str) and (value == "" or EDEN_USER.fullmatch(value)) else None
    if key == "disc":
        return value if isinstance(value, str) and len(value) <= 4 and (value == "" or value.isalnum()) else None
    if key in ("retroarchShaders", "retroarchOffBilinear", "xboxWide"):
        return value if value in SHADER_CHOICES else None
    if key == "retroarchShaderRecord":
        return clean_shader_record(value)
    return None


def clean_shader_record(raw):
    if not isinstance(raw, dict) or len(raw) > SHADER_RECORD_PATHS:
        return None
    kept = {}
    for path, entry in raw.items():
        if not (isinstance(path, str) and path.startswith("/") and len(path) < 4096
                and path.endswith((".cfg", ".slangp")) and isinstance(entry, dict)
                and type(entry.get("created")) is bool and isinstance(entry.get("keys"), dict)):
            continue
        keys = {}
        for key, line in entry["keys"].items():
            if key not in SHADER_KEYS or not isinstance(line, dict):
                continue
            original, written = line.get("original"), line.get("written")
            if _one_line(original, True) and _one_line(written, False):
                keys[key] = {"original": original, "written": written}
        cleaned = {"created": entry["created"], "keys": keys}
        if entry.get("letGo") is True and path.endswith(".cfg"):
            cleaned["letGo"] = True
        if path.endswith(".slangp"):
            preset = entry.get("preset")
            if keys or not (isinstance(preset, str) and PRESET_HASH.fullmatch(preset)):
                continue
            cleaned["preset"] = preset
        kept[path] = cleaned
    return kept


def _one_line(value, none_ok: bool) -> bool:
    if value is None:
        return none_ok
    return isinstance(value, str) and "\n" not in value and len(value) < 4096


def clean_row(raw) -> dict:
    if not isinstance(raw, dict):
        return {}
    kept = {}
    for key in DEFAULTS:
        value = clean_option(key, raw.get(key))
        if value is not None:
            kept[key] = value
    return kept


def write_row(path: Path, row: dict) -> None:
    refuse_newer_file(path, CURRENT_SCHEMA_VERSION)
    if row:
        ensure_dir(path.parent)
        save_json_file(path, {"schemaVersion": CURRENT_SCHEMA_VERSION, **row}, compact=True)
    else:
        try:
            os.unlink(path)
        except FileNotFoundError:
            pass


def _shader_rank(entry: dict) -> int:
    if entry["keys"]:
        return 2
    if entry.get("letGo"):
        return 1
    return 0


class MultiplayerGameOptionsStore:

    def __init__(self, *, base_dir: Path, settings_store):
        self._root = Path(base_dir) / FOLDER
        self._settings_store = settings_store
        self._lock = threading.Lock()
        self.touch = keep_game_id

    def _path(self, game_id: int):
        ulid = str(self._settings_store.load_config().get("activeUlid") or "")
        if not is_ulid(ulid) or not is_game_id(game_id):
            return None
        return self._root / ulid / f"{game_id}.json"

    def _read(self, path: Path) -> dict:
        raw = load_json_file(path, {})
        if is_newer_schema(raw, CURRENT_SCHEMA_VERSION):
            report_newer_schema(path)
            return {}
        return clean_row(raw)

    def get(self, game_id: int) -> dict:
        game_id = self.touch("game_options", game_id)
        path = self._path(game_id)
        if path is None:
            return copy.deepcopy(DEFAULTS)
        with self._lock:
            return {**copy.deepcopy(DEFAULTS), **self._read(path)}

    def eden_profile(self) -> str:
        return self._for_all(EDEN_FILE, "edenProfile")

    def set_eden_profile(self, profile: str) -> bool:
        return self._set_for_all(EDEN_FILE, "edenProfile", profile)

    def xbox_wide(self) -> str:
        return self._for_all(XBOX_FILE, "xboxWide")

    def set_xbox_wide(self, choice: str) -> bool:
        return self._set_for_all(XBOX_FILE, "xboxWide", choice)

    def _for_all(self, name: str, key: str) -> str:
        path = self._account_file(name)
        if path is None:
            return ""
        with self._lock:
            return self._read(path).get(key, "")

    def _set_for_all(self, name: str, key: str, value: str) -> bool:
        path = self._account_file(name)
        if path is None or clean_option(key, value) is None:
            return False
        with self._lock:
            return self._save(path, {key: value} if value else {})

    def _account_file(self, name: str):
        ulid = str(self._settings_store.load_config().get("activeUlid") or "")
        return self._root / ulid / name if is_ulid(ulid) else None

    def set(self, game_id: int, changes: dict) -> bool:
        game_id = self.touch("game_options", game_id)
        path = self._path(game_id)
        if path is None:
            return False
        with self._lock:
            row = self._read(path)
            for key, value in changes.items():
                cleaned = clean_option(key, value)
                if key in DEFAULTS and (cleaned is not None or value is None):
                    row[key] = cleaned
            row = {key: value for key, value in row.items() if value is not None and value != DEFAULTS[key]}
            return self._save(path, row)

    def _save(self, path: Path, row: dict) -> bool:
        try:
            write_row(path, row)
        except NewerSchemaFile:
            return False
        except OSError as e:
            decky.logger.warning("multiplayer: couldn't save the game's room options (%s)", type(e).__name__)
            return False
        return True

    def shader_paths(self, game_id: int) -> set:
        game_id = self.touch("game_options", game_id)
        own = self._path(game_id)
        held = set()
        with self._lock:
            try:
                files = [path for folder in self._root.iterdir() if is_ulid(folder.name) and folder.is_dir()
                         for path in folder.glob("*.json") if path != own]
            except OSError:
                return held
            for path in files:
                try:
                    if b"retroarchShaderRecord" not in path.read_bytes():
                        continue
                except OSError:
                    continue
                for file, entry in (self._read(path).get("retroarchShaderRecord") or {}).items():
                    if entry["keys"]:
                        held.add(file)
        return held

    def shader_records(self) -> list:
        records = []
        with self._lock:
            try:
                accounts = [folder for folder in self._root.iterdir() if is_ulid(folder.name) and folder.is_dir()]
            except OSError:
                return records
            for folder in accounts:
                for path in folder.glob("*.json"):
                    record = self._read(path).get("retroarchShaderRecord")
                    if record:
                        records.append(record)
        return records

    def port_game(self, ulid: str, old: int, new: int) -> str:
        source = self._root / ulid / f"{old}.json"
        destination = self._root / ulid / f"{new}.json"
        with self._lock:
            if not is_real_dir(source.parent):
                return "none"
            found, raw = read_store_file(source)
            if found == "missing":
                return "none"
            held, kept = read_store_file(destination)
            if found != "ok" or held not in ("ok", "missing"):
                return "stuck"
            incoming = clean_row(raw)
            row = clean_row(kept)

            merged = dict(row)
            for key in DEFAULTS:
                if key not in ("version", "retroarchShaderRecord") and key not in merged and key in incoming:
                    merged[key] = incoming[key]
            record = dict(row.get("retroarchShaderRecord") or {})
            overflow = {}
            for path, entry in sorted((incoming.get("retroarchShaderRecord") or {}).items()):
                if path in record:
                    if _shader_rank(entry) > _shader_rank(record[path]):
                        record[path] = entry
                elif len(record) < SHADER_RECORD_PATHS:
                    record[path] = entry
                else:
                    overflow[path] = entry
            merged["retroarchShaderRecord"] = record
            merged = {key: value for key, value in merged.items() if value is not None and value != DEFAULTS[key]}

            if held != "ok" or merged != row:
                write_row(destination, merged)
            if overflow:
                leftover = {"retroarchShaderRecord": overflow}
                if incoming != leftover:
                    write_row(source, leftover)
                return "stuck"
            source.unlink(missing_ok=True)
        return "moved"
