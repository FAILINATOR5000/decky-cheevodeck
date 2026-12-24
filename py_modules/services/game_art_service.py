import base64
import hashlib
import threading

import decky

from game_art_store import KEPT, SLOTS
from utils import is_non_ra_game

FETCH_TIMEOUT_SECONDS = 60
QUIESCE_TIMEOUT_SECONDS = 30
RA_PLACEHOLDERS = ("/Images/000001.png", "/Images/000002.png")


class _Run:
    def __init__(self, stop):
        self.stop = stop
        self.made = 0
        self.failed = 0


class GameArtService:
    def __init__(self, *, store, non_ra_index, fetch_ra_image, on_changed):
        self._store = store
        self._index = non_ra_index
        self._fetch_ra_image = fetch_ra_image
        self._on_changed = on_changed
        self._lock = threading.Lock()
        self._thread = None
        self._again = False
        self._stop = threading.Event()

    def start(self) -> None:
        with self._lock:
            self._again = True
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

    def resume(self) -> None:
        with self._lock:
            self._store.forget()
            self._stop = threading.Event()
            self._thread = None
            self._again = False

    def _work(self, stop) -> None:
        while True:
            with self._lock:
                if stop.is_set() or not self._again:
                    if self._stop is stop:
                        self._thread = None
                    return
                self._again = False
            run = _Run(stop)
            for step in (self._follow_ids, self._keep_ra_images):
                try:
                    step(run)
                except Exception as exc:
                    decky.logger.warning("game art: couldn't bring it up to date (%s)", type(exc).__name__)
            if run.made or run.failed:
                decky.logger.info("game art: %d image(s) saved, %d couldn't be", run.made, run.failed)

    def _for_each(self, run, game_ids, step) -> None:
        for game_id in game_ids:
            if run.stop.is_set():
                return
            try:
                changed = step(run, game_id)
                if changed is not None:
                    self._on_changed(changed)
            except Exception:
                run.failed += 1

    def _put(self, run, game_id: int, slot: str, source: str, stamp: str, blob) -> bool:
        if run.stop.is_set():
            return False
        try:
            kept = bool(blob) and self._store.put(game_id, slot, source, stamp, blob)
        except OSError:
            kept = False
        if not kept:
            run.failed += 1
            return False
        run.made += 1
        return True

    def _follow_ids(self, run) -> None:
        self._for_each(run, self._store.game_ids(), self._follow_id)

    def _follow_id(self, _run, game_id):
        target = self._index.resolve(game_id)
        if target == game_id:
            return None
        if is_non_ra_game(target):
            self._store.hand_over(game_id, target)
            return target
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
            if not path or path in RA_PLACEHOLDERS or run.stop.is_set() or (held is not None and held[0] in KEPT):
                continue
            found = self._fetch_ra_image(ra_id, slot, path) or ""
            stamp = hashlib.sha1(path.encode()).hexdigest()[:12]
            if self._put(run, game_id, slot, "ra", stamp, base64.b64decode(found.partition(";base64,")[2])):
                changed = game_id
        return changed
