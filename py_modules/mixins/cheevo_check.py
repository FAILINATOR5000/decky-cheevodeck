from pathlib import Path

import asyncio
import gzip
import json
import os
import re
import time
import urllib.parse
import urllib.request

import decky
import emulator_catalog

from es_de_library import is_es_de_folder
from mixins._context import PluginContext
from utils import atomic_file, ensure_dir, to_int, write_user_file


REFERENCE_DATA_BASE = "https://raw.githubusercontent.com/libretro/libretro-database/master"
REFERENCE_FETCH_TIMEOUT = 120
SCHEDULE_DOWNLOAD_WAIT_SECONDS = 5

_DAT_GAME_RE = re.compile(r"^game\s*\(", re.MULTILINE)
_DAT_NAME_RE = re.compile(r'^\s*name\s+"([^"]*)"', re.MULTILINE)
_DAT_ROM_RE = re.compile(r'\brom\s*\(\s*name\s+"([^"]*)"\s+size\s+(\d+)\s+crc\s+([0-9A-Fa-f]+)')


def _dat_stem(name: str) -> str:
    head, dot, tail = name.rpartition(".")
    if dot and 1 <= len(tail) <= 5 and tail.isalnum():
        return head
    return name


class CheevoCheckMixin(PluginContext):
    """IPC surface for the Cheevo Check utility.

    Thin on purpose, the same shape as the SMB mixin: the store owns
    persistence, the service owns the scan, and this only sequences the two and
    stays off the event loop.

    Nothing here takes an _ra_slot(). The scan never waits on plugin state and
    never blocks it, and the politeness a slot would have bought is handled
    inside the service instead, by fetching sequentially with a gap.
    """

    def _cheevo_check_start_dir(self) -> str:
        """What the folder picker should open on.

        The directory scanned last time first, because a second scan is nearly
        always the same library. Then an Emulation/roms folder: the one
        EmuDeck's settings name, the local one, and the one on each mounted SD
        card or USB drive, in that order, and home when there is none.
        """
        results = self.cheevo_check_store.load_results()
        previous = str((results or {}).get("root") or "").strip()
        if previous and os.path.isdir(previous):
            return previous
        return str(emulator_catalog.roms_folder(self.user_home) or self.user_home)

    async def get_cheevo_check_state(self):
        """Everything the page paints, in one call.

        Reading the results off disk is fast enough that the page doesn't need a
        loading state for it, but the RA database is megabytes and the page only
        ever asks it two questions, so ra_data_summary answers those without
        parsing the hashes.
        """
        state = await asyncio.to_thread(self._read_cheevo_check_state)
        return state

    def _read_cheevo_check_state(self) -> dict:
        summary = self.cheevo_check_store.ra_data_summary()
        status = self.cheevo_check_service.status()
        start = self._cheevo_check_start_dir()
        return {
            "running": status["running"],
            "scheduled": self._cheevo_check_schedule is not None,
            "error": status["error"],
            "progress": status["progress"],
            "hasherProblem": self.cheevo_check_service.hasher_problem(),
            "dolphinInstalled": self.cheevo_check_service.dolphin_installed(),
            "results": self.cheevo_check_service.shown_results(self.cheevo_check_store.load_results()),
            "verifyResults": self.cheevo_check_store.load_verify_results(),
            "dataAvailable": summary["available"],
            "dataBuiltAt": summary["builtAt"],
            "dataConsoles": summary["consoles"],
            "hasLocalHashCache": self.cheevo_check_store.has_hash_cache(),
            "startDir": start,
            "startDirKnown": start != str(self.user_home),
            "esDe": self._es_de_link(self.settings_store.load_config()),
        }

    def _es_de_link(self, cfg):
        store = self.settings_store
        return {
            "linked": store.get_es_de_linked(cfg),
            "folder": store.es_de_folder(cfg, self.user_home),
            "frontEnd": store.front_end_on(cfg),
        }

    async def save_es_de_link(self, linked, folder=None):
        return await asyncio.to_thread(self._save_es_de_link, bool(linked), folder)

    def _save_es_de_link(self, linked: bool, folder) -> dict:
        store = self.settings_store
        if (linked or folder) and not is_es_de_folder(folder or store.es_de_folder(store.load_config(), self.user_home)):
            return {"ok": False}
        if folder:
            store.update_es_de_folder(folder)
        store.update_es_de_linked(linked)
        if linked:
            self.game_art.start()
        return {"ok": True, "esDe": self._es_de_link(store.load_config())}

    async def cancel_cheevo_check_scan(self):
        """Ask the running scan to stop.

        Sets an event and returns. The worker notices at its next check point,
        so the page finds out the same way it finds out about anything else, on
        its next status poll.
        """
        return self.cheevo_check_service.cancel()

    async def get_cheevo_check_scan_status(self):
        """The fields that move while a scan runs, and whether one is scheduled.

        The page asks this every few seconds for the progress bar, and the full
        state carries the whole results blob: a disk read, a JSON parse and a
        serialise of everything the last scan found, for a bar. This one reads
        a couple of in-memory values, so it doesn't go through a thread.
        """
        return {
            **self.cheevo_check_service.status(),
            "scheduled": self._cheevo_check_schedule is not None,
            "scheduledAt": self._cheevo_check_scheduled_at(),
            "scheduledFrom": int(self._cheevo_check_made) if self._cheevo_check_schedule is not None else 0,
        }

    def _cheevo_check_scheduled_at(self) -> int:
        if self._cheevo_check_schedule is None:
            return 0
        return int(self._cheevo_check_due)

    async def start_cheevo_check_scan(self, root, offline: bool = False):
        cfg = self.settings_store.load_config()
        started = await asyncio.to_thread(
            self.cheevo_check_service.start,
            root=str(root or ""),
            offline=bool(offline),
            web_api_key=str(cfg.get("webApiKey", "")).strip(),
        )
        if started.get("ok"):
            decky.logger.info(
                "cheevocheck: scan started (offline=%s) on %s", bool(offline), root
            )
        return started

    async def start_cheevo_check_download(self):
        cfg = self.settings_store.load_config()
        started = await asyncio.to_thread(
            self.cheevo_check_service.start_download,
            web_api_key=str(cfg.get("webApiKey", "")).strip(),
        )
        if started.get("ok"):
            decky.logger.info("cheevocheck: RA data download started")
        return started

    async def schedule_cheevo_check_scan(self, root, delay_seconds=120):
        pending = self._cheevo_check_schedule
        if pending is not None:
            pending.cancel()
        folder = str(root or "").strip()
        delay = max(0, to_int(delay_seconds, 120))
        cfg = self.settings_store.load_config()
        self._cheevo_check_made = time.time()
        self._cheevo_check_due = self._cheevo_check_made + delay
        self._cheevo_check_schedule = self._spawn_background_task(
            self._run_scheduled_cheevo_check(folder, time.time(), str(cfg.get("activeUlid") or ""), delay)
        )
        decky.logger.info("cheevocheck: scheduled in %d s for %s", delay, folder)
        return {"ok": True}

    async def _run_scheduled_cheevo_check(self, root: str, made_at: float, ulid: str, delay: int):
        await asyncio.sleep(delay)
        while self.cheevo_check_service.downloading():
            await asyncio.sleep(SCHEDULE_DOWNLOAD_WAIT_SECONDS)
        try:
            await asyncio.to_thread(self._start_scheduled_cheevo_check, root, made_at, ulid)
        finally:
            if self._cheevo_check_schedule is asyncio.current_task():
                self._cheevo_check_schedule = None

    def _start_scheduled_cheevo_check(self, root: str, made_at: float, ulid: str) -> None:
        cfg = self.settings_store.load_config()
        web_api_key = str(cfg.get("webApiKey", "")).strip()
        results = self.cheevo_check_store.load_results() or {}
        if self.cheevo_check_service.status()["running"]:
            skipped = "a scan is already running"
        elif to_int(results.get("completedAt"), 0) >= int(made_at):
            skipped = "a scan finished since it was scheduled"
        elif not web_api_key or str(cfg.get("activeUlid") or "") != ulid:
            skipped = "the account changed"
        else:
            skipped = None
        if skipped:
            decky.logger.info("cheevocheck: scheduled scan skipped (%s)", skipped)
            return

        started = self.cheevo_check_service.start(root=root, offline=False, web_api_key=web_api_key)
        if started.get("ok"):
            decky.logger.info("cheevocheck: scheduled scan started on %s", root)
        else:
            decky.logger.warning("cheevocheck: scheduled scan refused (%s)", started.get("error"))

    async def get_cheevo_check_systems(self):
        import cheevo_check_systems as systems

        front_end = self.settings_store.front_end_on(self.settings_store.load_config())
        rows = [
            {"consoleId": system.console_id, "name": system.name, "folders": list(system.folders)}
            for system in systems.SYSTEMS
            if front_end or not systems.outside_ra(system.console_id)
        ]
        rows.sort(key=lambda row: row["name"].lower())
        return {"ok": True, "systems": rows}

    async def preview_cheevo_check_folders(self, root, offline: bool = False):
        return await asyncio.to_thread(
            self.cheevo_check_service.preview_folders, str(root or ""), bool(offline)
        )

    async def get_cheevo_check_preview_progress(self):
        return {"ok": True, "progress": self.cheevo_check_service.preview_progress()}

    async def cancel_cheevo_check_preview(self):
        return self.cheevo_check_service.cancel_preview()

    async def save_cheevo_check_folder_systems(self, root, changes):
        saved = await asyncio.to_thread(
            self.cheevo_check_store.save_folder_systems, str(root or ""), changes
        )
        return {"ok": saved}

    async def save_cheevo_check_report(self, dest_dir, content):
        """Write the results report where the user pointed.

        The text arrives already built by the page rather than being assembled
        here, which is what keeps it translated: every heading in it is a locale
        key the page already owns, and none of that wording exists in Python.
        This end only picks the filename and writes the bytes.
        """
        return await asyncio.to_thread(self._write_cheevo_check_report, dest_dir, content)

    def _write_cheevo_check_report(self, dest_dir, content) -> dict:
        folder = Path(str(dest_dir or "").strip())
        if not folder.is_dir():
            return {"ok": False, "error": "bad_folder"}

        text = str(content or "")
        if not text.strip():
            return {"ok": False, "error": "empty"}

        path = folder / f"cheevocheck_report_{time.strftime('%Y-%m-%d')}.txt"
        try:
            write_user_file(path, text, folder=folder)
        except OSError as exc:
            decky.logger.error("couldn't write the report to %s (%s)", path, exc)
            return {"ok": False, "error": "bad_folder"}
        decky.logger.info("cheevocheck: report saved to %s (%d bytes)", path, len(text))
        return {"ok": True, "name": path.name, "path": str(path)}

    async def save_cheevo_check_cache_hashes(self, value: bool):
        return {
            "ok": True,
            "cheevoCheckCacheHashes": self.settings_store.update_cheevo_check_cache_hashes(value),
        }

    async def save_cheevo_check_extract_to_ram(self, value: bool):
        return {
            "ok": True,
            "cheevoCheckExtractToRam": self.settings_store.update_cheevo_check_extract_to_ram(value),
        }

    async def save_cheevo_check_verify_hashes(self, value: bool):
        return {
            "ok": True,
            "cheevoCheckVerifyHashes": self.settings_store.update_cheevo_check_verify_hashes(value),
        }

    async def save_cheevo_check_skip_disc_verify(self, value: bool):
        return {
            "ok": True,
            "cheevoCheckSkipDiscVerify":
                self.settings_store.update_cheevo_check_skip_disc_verify(value),
        }

    async def save_cheevo_check_skip_cart_verify(self, value: bool):
        return {
            "ok": True,
            "cheevoCheckSkipCartVerify":
                self.settings_store.update_cheevo_check_skip_cart_verify(value),
        }

    async def save_cheevo_check_verify_speed(self, value: str):
        return {
            "ok": True,
            "cheevoCheckVerifySpeed": self.settings_store.update_cheevo_check_verify_speed(value),
        }

    async def save_cheevo_check_scan_collapsed(self, value: bool):
        return {
            "ok": True,
            "cheevoCheckScanCollapsed": self.settings_store.update_cheevo_check_scan_collapsed(value),
        }

    async def save_cheevo_check_results_collapsed(self, value: bool):
        return {
            "ok": True,
            "cheevoCheckResultsCollapsed": self.settings_store.update_cheevo_check_results_collapsed(value),
        }

    async def save_cheevo_check_verify_collapsed(self, value: bool):
        return {
            "ok": True,
            "cheevoCheckVerifyCollapsed": self.settings_store.update_cheevo_check_verify_collapsed(value),
        }

    async def save_cheevo_check_options_collapsed(self, value: bool):
        return {
            "ok": True,
            "cheevoCheckOptionsCollapsed": self.settings_store.update_cheevo_check_options_collapsed(value),
        }

    async def update_cheevo_check_reference_data(self):
        """Fetch newer catalogues than the ones bundled with the plugin.

        Optional throughout. The plugin ships with a full set, so this only
        ever adds newer data, and every failure leaves the bundled copy in
        place because a system is only written once its download has been
        parsed and found to hold entries. There is no way for this to end with
        less reference data than it started with, which is why it needs no
        undo.
        """
        return await asyncio.to_thread(self._update_cheevo_check_reference_data)

    def _update_cheevo_check_reference_data(self) -> dict:
        import cheevo_check_systems as systems
        import dat_index

        target = self.runtime_dir / "cheevo_check" / "dats"
        updated = []
        failed = []
        for system in systems.DAT_SYSTEMS:
            rows = self._fetch_reference_index(system)
            if rows is None:
                failed.append(system.name)
                continue
            path = target / f"{system.dat_key}.json.gz"
            try:
                ensure_dir(target)
                with atomic_file(path) as raw, gzip.GzipFile(filename=path.name, fileobj=raw, mode="wb", compresslevel=9) as out:
                    out.write(json.dumps(rows, separators=(",", ":")).encode("utf-8"))
            except OSError as exc:
                decky.logger.warning(
                    "cheevocheck: couldn't write the refreshed catalogue for %s (%s)",
                    system.name, exc,
                )
                failed.append(system.name)
                continue
            if dat_index.load(system.dat_key, bundled_dir=target) is None:
                try:
                    path.unlink()
                except OSError:
                    pass
                failed.append(system.name)
                continue
            updated.append(system.name)

        decky.logger.info(
            "cheevocheck: reference data refresh updated %d system(s), %d failed",
            len(updated), len(failed),
        )
        return {"ok": bool(updated), "updated": len(updated), "failed": len(failed)}

    def _fetch_reference_index(self, system):
        """One system's catalogues, re-parsed into the bundled index shape.

        The same clrmamepro parse the generator does, against the same pinned
        commit's directory layout but at whatever master holds now, which is
        the entire point of the button. A rename upstream shows up as a system
        in the failed count rather than as silently missing data, because the
        bundled copy is what keeps being used.
        """
        rows = []
        seen = set()
        for kind, name in system.dat_files:
            url = f"{REFERENCE_DATA_BASE}/{urllib.parse.quote(f'metadat/{kind}/{name}')}"
            try:
                with urllib.request.urlopen(
                    url, timeout=REFERENCE_FETCH_TIMEOUT, context=self._ssl_ctx
                ) as response:
                    text = response.read().decode("utf-8", "replace")
            except Exception as exc:
                decky.logger.warning(
                    "cheevocheck: couldn't fetch %s for %s (%s)", name, system.name, exc
                )
                return None
            for block in _DAT_GAME_RE.split(text)[1:]:
                title = _DAT_NAME_RE.search(block)
                if title is None:
                    continue
                roms = _DAT_ROM_RE.findall(block)
                if not roms:
                    continue
                tracks = [[int(size), crc.lower().zfill(8)] for _rom, size, crc in roms]
                stem = _dat_stem(roms[0][0]) if len(roms) == 1 else ""
                key = (title.group(1), stem, tuple(crc for _size, crc in tracks))
                if key in seen:
                    continue
                seen.add(key)
                rows.append([title.group(1), "" if stem == title.group(1) else stem, tracks])
        return rows or None

    async def clear_cheevo_check_hash_cache(self):
        cleared = await asyncio.to_thread(self.cheevo_check_store.clear_hash_cache)
        return {"ok": True, "cleared": len(cleared)}

    async def get_cheevo_check_last_system_id(self):
        return {
            "ok": True,
            "cheevoCheckLastSystemId": self.settings_store.get_cheevo_check_last_system_id(),
        }

    async def save_cheevo_check_last_system_id(self, system_id):
        return {
            "ok": True,
            "cheevoCheckLastSystemId": self.settings_store.update_cheevo_check_last_system_id(system_id),
        }
