import base64
import hashlib
import os
import threading
import time
from functools import partial
from pathlib import Path

import decky

import subprocess_util
from es_de_library import EsDeLibrary
from game_art_store import KEPT, SLOTS
from utils import ensure_dir, is_non_ra_game, write_file_atomic

FETCH_TIMEOUT_SECONDS = 60
QUIESCE_TIMEOUT_SECONDS = 30
RA_PLACEHOLDERS = ("/Images/000001.png", "/Images/000002.png")
FFMPEG = "/usr/bin/ffmpeg"
CONVERT_TIMEOUT_SECONDS = 30
MAX_PIXELS = 100_000_000
TELL_EVERY_SECONDS = 3
FROM_ES_DE = {
    "icon": ("covers", "titlescreens"),
    "ingame": ("screenshots", "titlescreens"),
    "boxart": ("covers",),
}
ES_DE_KINDS = ("covers", "screenshots", "titlescreens")
_READERS = (
    (b"\x89PNG", "png_pipe"), (b"\xff\xd8\xff", "jpeg_pipe"), (b"RIFF", "webp_pipe"), (b"\x00\x00\x01\x00", "ico"),
)
_SQUARE = "crop='min(iw,ih)':'min(iw,ih)',scale='min(iw,256)':'min(ih,256)':flags=lanczos"
_WHOLE = "scale='min(iw,960)':'min(ih,480)':force_original_aspect_ratio=decrease:flags=lanczos"


class AnimatedImageError(ValueError):
    pass


def _is_animated_webp(source: Path) -> bool:
    with open(source, "rb") as handle:
        head = handle.read(21)
    return len(head) == 21 and head[:4] == b"RIFF" and head[8:16] == b"WEBPVP8X" and bool(head[20] & 2)


class _Run:
    def __init__(self, stop):
        self._stop = stop
        self.ended = False
        self.made = 0
        self.untold = 0
        self.told_at = time.monotonic()
        self.failed = 0

    def is_over(self) -> bool:
        return self.ended or self._stop.is_set()


class GameArtService:
    def __init__(self, *, store, info_store, non_ra_index, fetch_ra_image, on_changed, on_made, first_games, settings_store,
                 scratch_dir, user_home):
        self._store = store
        self._info_store = info_store
        self._index = non_ra_index
        self._fetch_ra_image = fetch_ra_image
        self._on_changed = on_changed
        self._on_made = on_made
        self._first_games = first_games
        self._settings_store = settings_store
        self._scratch_dir = Path(scratch_dir)
        self._user_home = user_home
        self._lock = threading.Lock()
        self._own_lock = threading.Lock()
        self._thread = None
        self._again = False
        self._fill = False
        self._stop = threading.Event()

    def start(self, fill=True) -> None:
        with self._lock:
            self._again = True
            self._fill = self._fill or fill
            if self._thread is None and not self._stop.is_set():
                self._thread = threading.Thread(target=self._work, args=(self._stop,), name="game-art", daemon=True)
                self._thread.start()

    def stop(self) -> None:
        self._stop.set()

    def quiesce(self) -> None:
        self._stop.set()
        thread = self._thread
        if thread is not None:
            thread.join(QUIESCE_TIMEOUT_SECONDS)
        if self._own_lock.acquire(timeout=QUIESCE_TIMEOUT_SECONDS):
            self._own_lock.release()

    def resume(self) -> None:
        with self._lock:
            self._store.forget()
            self._info_store.forget()
            self._stop = threading.Event()
            self._thread = None
            self._again = False
            self._fill = False

    @property
    def stop_event(self) -> threading.Event:
        return self._stop

    def keep_own(self, game_id: int, slot: str, path: str) -> bool:
        stop = self._stop
        with self._own_lock:
            return self._keep_own(stop, game_id, slot, Path(path))

    def keep_own_blob(self, game_id: int, slot: str, blob: bytes, stop) -> bool:
        fetched = self._scratch_dir / "own-art.img"
        with self._own_lock:
            try:
                return self._keep_own(stop, game_id, slot, fetched, blob)
            finally:
                fetched.unlink(missing_ok=True)

    def _keep_own(self, stop, game_id: int, slot: str, source: Path, new_blob=None) -> bool:
        try:
            if new_blob is not None:
                ensure_dir(self._scratch_dir)
                write_file_atomic(source, new_blob)
            if not source.is_file():
                return False
            if _is_animated_webp(source):
                raise AnimatedImageError
            blob = self._converted(source, slot, "own-art.webp")
            if not blob or stop.is_set():
                return False
            return self._store.put(game_id, slot, "user", hashlib.sha1(blob).hexdigest()[:12], blob)
        except OSError as exc:
            decky.logger.warning("game art: couldn't keep a chosen image (%s)", type(exc).__name__)
            return False

    def _work(self, stop) -> None:
        while True:
            with self._lock:
                if stop.is_set() or not self._again:
                    if self._stop is stop:
                        self._thread = None
                    return
                self._again = False
                steps = [self._follow_ids, self._keep_ra_images]
                if self._fill:
                    steps.append(self._fill_from_es_de)
                self._fill = False
            run = _Run(stop)
            for step in steps:
                try:
                    step(run)
                except Exception as exc:
                    decky.logger.warning("game art: couldn't bring it up to date (%s)", type(exc).__name__)
            if run.made or run.failed:
                decky.logger.info("game art: %d image(s) saved, %d couldn't be", run.made, run.failed)
            if run.untold:
                self._on_made()

    def _for_each(self, run, game_ids, step) -> None:
        for game_id in game_ids:
            if run.is_over():
                return
            try:
                changed = step(run, game_id)
                if changed is not None:
                    self._on_changed(changed)
            except Exception:
                run.failed += 1

    def _put(self, run, game_id: int, slot: str, source: str, stamp: str, blob, still=None) -> bool:
        if run.is_over():
            return False
        try:
            kept = bool(blob) and self._store.put(game_id, slot, source, stamp, blob, still)
        except OSError:
            kept = False
        if not kept:
            run.failed += 1
            return False
        run.made += 1
        run.untold += 1
        if time.monotonic() - run.told_at >= TELL_EVERY_SECONDS:
            run.untold = 0
            run.told_at = time.monotonic()
            self._on_made()
        return True

    def _follow_ids(self, run) -> None:
        self._for_each(run, sorted({*self._store.game_ids(), *self._info_store.game_ids()}), self._follow_id)

    def _follow_id(self, _run, game_id):
        target = self._index.resolve(game_id)
        if target == game_id:
            return None
        if is_non_ra_game(target):
            self._info_store.hand_over(game_id, target)
            self._store.hand_over(game_id, target)
            return target
        self._info_store.drop(game_id)
        self._store.drop(game_id)
        return None

    def _keep_ra_images(self, run) -> None:
        rows = self._index.demoted_rows()
        self._for_each(run, sorted(rows), lambda run, ra_id: self._keep_images_of(run, ra_id, rows[ra_id]))

    def _keep_images_of(self, run, ra_id: int, row: dict):
        game_id = self._index.resolve(row["to"])
        if row.get("back") or not is_non_ra_game(game_id):
            return None
        changed = None
        for slot in SLOTS:
            path = row["images"][slot]
            held = self._store.held(game_id, slot)
            if not path or path in RA_PLACEHOLDERS or run.is_over() or (held is not None and held[0] in KEPT):
                continue
            found = self._fetch_ra_image(ra_id, slot, path) or ""
            blob = base64.b64decode(found.partition(";base64,")[2])
            stamp = hashlib.sha1(path.encode()).hexdigest()[:12]
            if self._put(run, game_id, slot, "ra", stamp, blob, partial(self._still_named, ra_id, slot, path)):
                changed = game_id
        return changed

    def _still_named(self, ra_id: int, slot: str, path: str) -> bool:
        row = self._index.demoted_rows().get(ra_id)
        return row is not None and row["images"][slot] == path

    def _linked_folder(self):
        cfg = self._settings_store.load_config()
        if not self._settings_store.front_end_on(cfg) or not self._settings_store.get_es_de_linked(cfg):
            return None
        return self._settings_store.es_de_folder(cfg, self._user_home)

    def _fill_from_es_de(self, run) -> None:
        folder = self._linked_folder()
        entries = self._index.entries()
        if folder is None or not entries:
            return
        library = EsDeLibrary(folder, self._user_home)
        has_ffmpeg = os.path.isfile(FFMPEG)

        def may_go_on():
            if run.is_over() or self._linked_folder() != folder:
                run.ended = True
            elif not has_ffmpeg:
                decky.logger.warning("game art: no images from ES-DE, %s isn't there", FFMPEG)
                run.ended = True
            return not run.ended

        first = dict.fromkeys(self._index.resolve(game_id) for game_id in self._first_games())
        first = [game_id for game_id in first if game_id in entries]
        rest = sorted(entries.keys() - set(first), key=lambda game_id: (entries[game_id].get("title") or "").lower())
        for game_ids, slots in ((first, SLOTS), (rest, ("icon",)), (rest, ("ingame", "boxart"))):
            self._for_each(run, game_ids, lambda run, game_id, slots=slots: self._copy_images_of(
                run, game_id, slots, entries[game_id], library, may_go_on))
        if not run.is_over():
            for game_id in self._store.game_ids():
                if game_id not in entries:
                    self._store.drop(game_id, keep=KEPT)

    def _copy_images_of(self, run, game_id: int, slots, entry: dict, library, may_go_on):
        if self._index.resolve(game_id) != game_id:
            return None
        paths = [item["path"] for item in entry["files"]]
        if entry.get("playlist"):
            paths.append(entry["playlist"])
        images = library.images(paths, ES_DE_KINDS)
        changed = None
        for slot in slots:
            kinds = FROM_ES_DE[slot]
            kind = next((kind for kind in kinds if kind in images), None)
            held = self._store.held(game_id, slot)
            if kind is None or (held and (held[0] in KEPT or kinds.index(held[0]) < kinds.index(kind))):
                continue
            try:
                found = images[kind].stat()
            except OSError:
                run.failed += 1
                continue
            stamp = f"{found.st_size:x}-{found.st_mtime_ns:x}"
            if held == (kind, stamp):
                continue
            if not may_go_on():
                break
            blob = self._converted(images[kind], slot, "game-art.webp")
            if self._put(run, game_id, slot, kind, stamp, blob):
                changed = game_id
        return changed

    def _converted(self, source: Path, slot: str, scratch_name: str):
        try:
            with open(source, "rb") as handle:
                magic = handle.read(4)
        except OSError:
            return None
        reader = next((name for start, name in _READERS if magic.startswith(start)), None)
        if reader is None:
            return None
        ensure_dir(self._scratch_dir)
        made = self._scratch_dir / scratch_name
        made.unlink(missing_ok=True)
        code, _out, _err = subprocess_util.run_command([
            "/usr/bin/nice", "-n", "19", FFMPEG, "-y", "-v", "error", "-threads", "1", "-max_pixels", str(MAX_PIXELS),
            "-f", reader, "-i", str(source), "-vf", _SQUARE if slot == "icon" else _WHOLE,
            "-frames:v", "1", "-c:v", "libwebp", "-q:v", "82", str(made),
        ], timeout=CONVERT_TIMEOUT_SECONDS, as_data_owner=True)
        try:
            return made.read_bytes() if code == 0 else None
        finally:
            made.unlink(missing_ok=True)
