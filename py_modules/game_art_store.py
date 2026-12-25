import base64
import os
import re
import threading
from pathlib import Path

import decky

from utils import durable_writes, ensure_dir, is_non_ra_game, write_file_atomic

SLOTS = ("icon", "ingame", "boxart")
KEPT = ("user", "ra")
_SOURCES = ("user", "ra", "covers", "screenshots", "titlescreens")
_NAME = re.compile(r"(-\d{15})\.(" + "|".join(SLOTS) + r")\.(" + "|".join(_SOURCES) + r")\.([0-9a-z-]{1,40})\.img")
_TYPES = ((b"\x89PNG", "image/png"), (b"\xff\xd8\xff", "image/jpeg"), (b"RIFF", "image/webp"), (b"GIF8", "image/gif"))


def _type_of(blob: bytes):
    return next((kind for magic, kind in _TYPES if blob.startswith(magic)), None)


class GameArtStore:
    def __init__(self, folder):
        self._folder = Path(folder)
        self._lock = threading.RLock()
        self._images = None

    def _load(self) -> dict:
        if self._images is None:
            images = {}
            try:
                names = sorted(os.listdir(self._folder))
            except OSError:
                names = []
            for name in names:
                parts = _NAME.fullmatch(name)
                if parts is None or not is_non_ra_game(int(parts.group(1))):
                    continue
                key = (int(parts.group(1)), parts.group(2))
                images[key] = self._better(images.get(key), name)
            self._images = images
        return self._images

    def _better(self, held, name: str) -> str:
        if held is None:
            return name
        ranked = sorted((held, name), key=lambda each: (self._rank(each), -self._written(each)))
        try:
            self._unlink(ranked[1])
        except OSError:
            pass
        return ranked[0]

    def _rank(self, name: str) -> int:
        return min(_SOURCES.index(name.split(".")[2]), len(KEPT))

    def _written(self, name: str) -> int:
        try:
            return (self._folder / name).stat().st_mtime_ns
        except OSError:
            return 0

    def _unlink(self, name: str) -> None:
        (self._folder / name).unlink(missing_ok=True)

    def held(self, game_id: int, slot: str):
        with self._lock:
            name = self._load().get((game_id, slot))
        return tuple(name.split(".")[2:4]) if name is not None else None

    def token(self, game_id: int, slot: str):
        held = self.held(game_id, slot)
        return f"art:{held[0]}.{held[1]}" if held is not None else None

    def data_uri(self, game_id: int, slot: str):
        with self._lock:
            name = self._load().get((game_id, slot))
            if name is None:
                return None
            try:
                blob = (self._folder / name).read_bytes()
            except OSError as exc:
                decky.logger.warning("game art: couldn't read %s (%s)", name, type(exc).__name__)
                self._images = None
                return None
            kind = _type_of(blob)
            if kind is None:
                decky.logger.warning("game art: %s isn't a picture; removed it", name)
                self._unlink(name)
                del self._images[(game_id, slot)]
                return None
        return f"data:{kind};base64,{base64.b64encode(blob).decode('ascii')}"

    def put(self, game_id: int, slot: str, source: str, stamp: str, blob: bytes, still=None) -> bool:
        if _type_of(blob) is None:
            return False
        name = f"{game_id}.{slot}.{source}.{stamp}.img"
        ensure_dir(self._folder)
        with durable_writes():
            write_file_atomic(self._folder / name, blob)
        with self._lock:
            images = self._load()
            if not os.path.isfile(self._folder / name):
                return False
            if still is not None and not still():
                self._unlink(name)
                return False
            before = images.get((game_id, slot))
            if before is not None and self._rank(before) < self._rank(name):
                self._unlink(name)
                return False
            images[(game_id, slot)] = name
            if before is not None and before != name:
                self._unlink(before)
        return True

    def game_ids(self) -> list:
        with self._lock:
            return sorted({game_id for game_id, _slot in self._load()})

    def drop(self, game_id: int, keep=(), slots=SLOTS) -> None:
        with self._lock:
            images = self._load()
            for slot in slots:
                name = images.get((game_id, slot))
                if name is not None and name.split(".")[2] not in keep:
                    self._unlink(name)
                    del images[(game_id, slot)]

    def hand_over(self, old: int, new: int) -> None:
        with self._lock:
            images = self._load()
            for slot in SLOTS:
                name = images.get((old, slot))
                held = images.get((new, slot))
                if name is None or (held is not None and self._rank(held) <= self._rank(name)):
                    continue
                moved = f"{new}.{name.partition('.')[2]}"
                os.replace(self._folder / name, self._folder / moved)
                del images[(old, slot)]
                images[(new, slot)] = moved
                if held is not None:
                    self._unlink(held)
            self.drop(old)

    def forget(self) -> None:
        with self._lock:
            self._images = None
