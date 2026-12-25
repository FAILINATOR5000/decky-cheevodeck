import asyncio
import base64
import threading
import time
from pathlib import Path

import decky
import memories_capture
import memories_clips
import memories_export
import memories_resolver
import memories_share
import memories_thumbs

import memories_transfer
import steam_shortcuts

from services import memories_video_service, nearby_transfer_service

from memories_store import ALL_GAMES_ID, MISC_GAME_ID
from mixins._context import PluginContext
from utils import ensure_dir, is_non_ra_game, is_ra_game, norm_game_id, to_float, to_int, write_file_atomic


_RESOLVE_COOLDOWN_SECONDS = 5
CAPTURED_GAME_WAIT_SECONDS = 10

FULL_IMAGE_MAX_BYTES = 32 * 1024 * 1024

_MIN_SNIPPET_SECONDS = 1.0


def _read_slice(path: Path, offset: int, limit: int):
    """Bytes ``offset`` onwards from ``path``, at most ``limit`` of them.

    Returns the bytes and the file's whole size, so a caller reading in pieces
    knows when it has them all without a second call. A limit of zero reads to
    the end.
    """
    with path.open("rb") as handle:
        size = handle.seek(0, 2)
        handle.seek(offset)
        return handle.read(limit) if limit > 0 else handle.read(), size


def _boot_seconds() -> float:
    return time.clock_gettime(time.CLOCK_BOOTTIME)


def _clip_moment(seconds: float) -> str:
    whole = int(max(seconds, 0.0) + 0.5)
    hours, rest = divmod(whole, 3600)
    minutes, secs = divmod(rest, 60)
    if hours:
        return f"{hours}h{minutes:02d}m{secs:02d}s"
    return f"{minutes}m{secs:02d}s"


class MemoriesMixin(PluginContext):

    async def save_memories_auto_capture(self, value: bool):
        saved = self.settings_store.update_memories_auto_capture(value)
        self.milestones_service.state_changed()
        return {
            "ok": True,
            "memoriesAutoCapture": saved,
        }

    async def save_memories_delete_source(self, value: bool):
        return {
            "ok": True,
            "memoriesDeleteSource": self.settings_store.update_memories_delete_source(value),
        }

    async def save_memories_per_page(self, value):
        return {
            "ok": True,
            "memoriesPerPage": self.settings_store.update_memories_per_page(value),
        }

    async def save_memories_video(self, value: bool):
        return {
            "ok": True,
            "memoriesVideo": self.settings_store.update_memories_video(value),
        }

    async def save_memories_remux(self, value: bool):
        return {
            "ok": True,
            "memoriesRemux": self.settings_store.update_memories_remux(value),
        }

    async def save_memories_muted(self, value: bool):
        return {
            "ok": True,
            "memoriesMuted": self.settings_store.update_memories_muted(value),
        }

    async def save_memories_delete_steam_clip(self, value: bool):
        return {
            "ok": True,
            "memoriesDeleteSteamClip": self.settings_store.update_memories_delete_steam_clip(value),
        }

    async def save_memories_share_quality(self, value: str):
        return {
            "ok": True,
            "memoriesShareQuality": self.settings_store.update_memories_share_quality(value),
        }

    async def save_memories_encode_priority(self, value: str):
        return {
            "ok": True,
            "memoriesEncodePriority": self.settings_store.update_memories_encode_priority(value),
        }

    async def save_memories_share_credit(self, value: bool):
        return {
            "ok": True,
            "memoriesShareCredit": self.settings_store.update_memories_share_credit(value),
        }

    async def save_memories_share_stamp_name(self, value: bool):
        return {
            "ok": True,
            "memoriesShareStampName": self.settings_store.update_memories_share_stamp_name(value),
        }

    async def save_memories_share_stamp_badge(self, value: bool):
        return {
            "ok": True,
            "memoriesShareStampBadge": self.settings_store.update_memories_share_stamp_badge(value),
        }

    async def start_memories_video_move(self, value):
        """Move the clip copies to a directory the user picked.

        The setting is not written here. It is flipped by the service once every
        file has landed and been checked, so a move that fails leaves both the
        old files and the old setting exactly as they were. An empty value moves
        them back to the default location, which is the same journey in reverse
        rather than a separate path.
        """
        picked = str(value or "").strip()

        def settled(root):
            self.settings_store.update_memories_video_path(picked)
            self.memories_store.set_videos_root(root)
            decky.logger.info(
                "memories: the video root is now %s",
                picked or "the default location",
            )

        current = self.settings_store.get_memories_video_path(self.settings_store.load_config())
        async with self._memories_adopt_lock:
            if self.memories_transfer_service.running():
                return {"ok": False, "error": memories_video_service.ERROR_BUSY}
            return self.memories_video_service.start(
                self.memories_store.videos_root(), current != "", picked, settled,
                pictures_root=self.memories_store.pictures_root(),
            )

    async def memories_video_move_status(self):
        """How far the move has got, and where the copies live now.

        The location travels with the progress because the move flips the
        setting itself, so this is the only thing that can tell the panel the
        files have landed somewhere new. ``rootAvailable`` is false when the
        drive holding them is not mounted, which is not the same as the videos
        being gone.
        """
        picked = self.settings_store.get_memories_video_path(self.settings_store.load_config())
        root = self.memories_store.videos_root()
        return {
            **self.memories_video_service.status(),
            "picked": picked,
            "root": str(root),
            "rootAvailable": memories_video_service.root_available(root, picked != ""),
        }

    async def cancel_memories_video_move(self):
        """Stop a move in flight and put back whatever it had copied.

        The setting and the original files are untouched by a cancel, so the
        answer to one is the state the user was already in.
        """
        return self.memories_video_service.cancel()

    async def memories_export_counts(self):
        return await asyncio.to_thread(self.memories_transfer_service.counts)

    async def memories_export_weight(self):
        return await asyncio.to_thread(self.memories_transfer_service.weigh)

    async def start_memories_export(self, folder: str = "", include_videos: bool = True):
        async with self._memories_adopt_lock:
            if self.memories_video_service.running():
                return {"ok": False, "error": memories_video_service.ERROR_BUSY}
            return await asyncio.to_thread(
                self.memories_transfer_service.start_export, folder, bool(include_videos)
            )

    async def list_memory_bundles(self, folder: str = ""):
        return await asyncio.to_thread(
            memories_transfer.list_bundles, Path(str(folder or "").strip())
        )

    async def start_memories_import(self, bundle: str = "", mode: str = "merge"):
        async with self._memories_adopt_lock:
            if self.memories_video_service.running():
                return {"ok": False, "error": memories_video_service.ERROR_BUSY}
            return await asyncio.to_thread(
                self.memories_transfer_service.start_import, bundle, str(mode or "merge")
            )

    async def memories_transfer_status(self):
        return self.memories_transfer_service.status()

    async def cancel_memories_transfer(self):
        return self.memories_transfer_service.cancel()

    async def set_nearby_visible(self, visible: bool = False, entry: bool = False, page: str = "memories"):
        if page not in nearby_transfer_service.PAGES:
            return {"ok": False, "error": nearby_transfer_service.ERROR_UNAVAILABLE}
        return await self.nearby_transfer_service.set_visible(bool(visible), bool(entry), page)

    async def discover_nearby_devices(self):
        return await self.nearby_transfer_service.discover()

    async def start_nearby_import(self, device_id: str = "", include_videos: bool = True, mode: str = "merge"):
        async with self._memories_adopt_lock:
            if self.memories_video_service.running():
                return {"ok": False, "error": memories_video_service.ERROR_BUSY}
            return await self.nearby_transfer_service.start_pull(
                str(device_id or ""), bool(include_videos), str(mode or "merge")
            )

    async def recover_memories_restore(self):
        if self.memories_video_service.running():
            return {"ok": False, "error": memories_video_service.ERROR_BUSY}
        return await asyncio.to_thread(self.memories_transfer_service.recover_stashed)

    async def discard_memories_restore(self):
        if self.memories_video_service.running():
            return {"ok": False, "error": memories_video_service.ERROR_BUSY}
        return await asyncio.to_thread(self.memories_transfer_service.discard_stashed)

    async def read_memory_clip_part(self, game_id, memory_id: str, name: str, offset=0, limit=0):
        """Part of one file out of a memory's own copy of a clip, base64 encoded.

        The panel cannot open a local path and nothing serves this tree over
        HTTP, so playback of an owned clip goes through here. ``offset`` and
        ``limit`` cut a piece out of the middle of a segment; a limit of zero
        reads the whole file, which is what the manifest and the init segments
        want. The reply always carries ``size``, the length of the whole file,
        because the player uses it to tell a piece that ends a segment from one
        that has more behind it.

        This route carries about twenty megabytes a second, so a 4K segment is
        half a second on its own. That is the reason for the pieces: the player
        can start on the first of them rather than on all ten megabytes.
        """
        if not memories_clips.is_segment_name(name):
            return {"ok": False, "error": "bad_name"}

        folder = await asyncio.to_thread(
            self.memories_store.video_source_for, game_id, str(memory_id or "")
        )
        if folder is None:
            return {"ok": False, "error": "not_found", "rootAvailable": True}

        start = max(to_int(offset, 0), 0)
        span = max(to_int(limit, 0), 0)
        try:
            raw, size = await asyncio.to_thread(_read_slice, folder / name, start, span)
        except OSError as e:
            picked = self.settings_store.get_memories_video_path(self.settings_store.load_config())
            available = memories_video_service.root_available(
                self.memories_store.videos_root(), picked != ""
            )
            if not available or not isinstance(e, FileNotFoundError):
                decky.logger.warning(
                    "memories: couldn't read %s for memory %s (%s)",
                    name, memory_id, type(e).__name__,
                )
            return {"ok": False, "error": "unreadable", "rootAvailable": available}

        return {"ok": True, "data": base64.b64encode(raw).decode("ascii"), "size": size}

    async def load_memories(self, game_id=None, order: str = "desc"):
        """Every memory for one game, newest first.

        Unchunked, unlike the thumbnails: the page needs the whole filtered list
        to count it, sort it and page through it, so handing it back in pieces
        would only move the assembly.

        The All Games sentinel asks for every game at once instead, which is the
        one read in the feature that lists anything.
        """
        return await asyncio.to_thread(self._load_memories_sync, game_id, order)

    def _load_memories_sync(self, game_id, order):
        if to_int(game_id, ALL_GAMES_ID) == ALL_GAMES_ID:
            found = self.memories_store.load_all(order == "asc")
        else:
            picked = self.settings_store.get_memories_video_path(self.settings_store.load_config())
            reachable = memories_video_service.root_available(self.memories_store.videos_root(), picked != "")
            found = self.memories_store.load_for_game(game_id, clips_reachable=reachable)
        return {**found, "memories": [self._titled(memory) for memory in found["memories"]]}

    def _titled(self, memory):
        return {**memory, "gameTitle": self._title_now(memory["gameId"], memory["gameTitle"])}

    async def load_latest_memory(self):
        return await asyncio.to_thread(self._load_latest_memory_sync)

    def _load_latest_memory_sync(self):
        latest = self.memories_store.latest_memory()
        memory = latest["memory"]
        return {**latest, "memory": self._titled(memory) if memory else None}

    async def load_memory_games(self):
        """Every game this account has memories for, with its count."""
        return await asyncio.to_thread(self._load_memory_games_sync)

    def _load_memory_games_sync(self):
        listing = self.memories_store.games_with_memories()
        games = [self._dress(row, "gameTitle") for row in listing["games"]]
        games.sort(key=lambda row: (row["gameId"] == MISC_GAME_ID, row["gameTitle"].lower()))
        return {**listing, "games": games}

    async def load_memory_thumbs(self, items=None):
        """Grid tiles for a page of memories, as data URIs.

        ``items`` is a list of ``{"gameId": n, "path": s}``. Each carries its own
        game id because an All Games page mixes them, and the thumbnail tree is
        keyed per game.

        Chunked by the caller at twelve rather than the plugin's usual
        twenty-four, because a thumbnail is around 15 KB where an icon is 2 KB
        and a full page would otherwise be the largest message the plugin moves.
        Anything missing a tile is generated here, four at a time.
        """
        return await asyncio.to_thread(self._load_memory_thumbs_sync, items or [])

    def _load_memory_thumbs_sync(self, items):
        jobs = []
        games = set()
        for item in items:
            if not isinstance(item, dict):
                continue
            relative = item.get("path")
            picture = self.memories_store.safe_picture_path(relative)
            if picture is None:
                continue
            game_id = norm_game_id(item.get("gameId"))
            if game_id is None:
                game_id = MISC_GAME_ID
            games.add(game_id)
            jobs.append((
                relative,
                picture,
                self.memories_store.thumb_path(game_id, relative),
            ))
        if not jobs:
            return {"ok": True, "thumbs": {}}

        for game_id in games:
            try:
                self.memories_store.ensure_thumb_dir(game_id)
            except OSError as e:
                decky.logger.warning("memories: couldn't prepare the thumbnail folder (%s)", type(e).__name__)

        made = memories_thumbs.fill_missing(jobs)
        thumbs = {}
        for relative, _source, _destination in jobs:
            landed = made.get(relative)
            thumbs[relative] = memories_thumbs.read_as_data_uri(landed) if landed else None
        return {"ok": True, "thumbs": thumbs}

    async def load_memory_full(self, game_id=None, path: str = ""):
        """One memory at full size, for the viewer.

        The largest message this plugin moves. Past the cap the tile is served
        instead of the picture: a slightly soft image beats a modal that never
        opens.
        """
        return await asyncio.to_thread(self._load_memory_full_sync, game_id, path)

    def _load_memory_full_sync(self, game_id, path):
        picture = self.memories_store.safe_picture_path(path)
        if picture is None:
            return {"ok": False, "dataUri": None}
        try:
            size = picture.stat().st_size
        except OSError:
            return {"ok": False, "dataUri": None}

        if size > FULL_IMAGE_MAX_BYTES:
            thumb = self.memories_store.thumb_path(game_id, path)
            return {
                "ok": True,
                "downscaled": True,
                "dataUri": memories_thumbs.read_as_data_uri(thumb) if thumb.exists() else None,
            }

        return {"ok": True, "downscaled": False, "dataUri": memories_thumbs.read_as_data_uri(picture)}

    async def update_memory(self, game_id=None, memory_id: str = "", caption=None, tag=None, color=None):
        return await asyncio.to_thread(
            self.memories_store.update_memory,
            game_id,
            memory_id,
            caption=caption,
            tag=tag,
            color=color,
        )

    async def delete_memory(self, game_id=None, memory_id: str = ""):
        return await asyncio.to_thread(self.memories_store.delete_memory, game_id, memory_id)

    async def move_memory(
        self,
        game_id=None,
        memory_id: str = "",
        destination_game_id=None,
        game_title: str = "",
        console_name: str = "",
        image_icon: str = "",
    ):
        """Re-file one memory under a different game.

        The three identity strings come from whichever picker the user chose
        from, so the destination game gets a name and an icon even when it had
        no memories before this one.
        """
        destination = norm_game_id(destination_game_id)
        base = await asyncio.to_thread(self._memories_game, destination) if destination is not None else {}
        if "title" in base:
            destination_game_id = base["gameId"]
            game_title = base["title"]
            image_icon = self.icon_service.game_icon_url(base["imageIcon"]) or ""
        elif is_non_ra_game(destination):
            image_icon = ""
        return await asyncio.to_thread(
            self.memories_store.move_memory,
            game_id,
            memory_id,
            destination_game_id,
            game_title=game_title,
            console_name=console_name,
            image_icon=image_icon,
        )

    async def add_memory_bookmark(self, game_id=None, memory_id: str = "", media_time=0):
        return await asyncio.to_thread(
            self.memories_store.add_bookmark, game_id, memory_id, media_time
        )

    async def rename_memory_bookmark(
        self, game_id=None, memory_id: str = "", bookmark_id: str = "", name: str = ""
    ):
        return await asyncio.to_thread(
            self.memories_store.rename_bookmark, game_id, memory_id, bookmark_id, name
        )

    async def remove_memory_bookmark(self, game_id=None, memory_id: str = "", bookmark_id: str = ""):
        return await asyncio.to_thread(
            self.memories_store.remove_bookmark, game_id, memory_id, bookmark_id
        )

    async def save_memory_bookmark_clip(
        self, game_id=None, memory_id: str = "", bookmark_id: str = "", folder: str = ""
    ):
        return await asyncio.to_thread(
            self._save_memory_bookmark_clip_sync, game_id, memory_id, bookmark_id, folder
        )

    async def save_memory_media(self, game_id=None, memory_id: str = "", folder: str = ""):
        """Write one memory's picture or clip into a folder the user picked.

        Returns ``{"ok": True, "name": <filename>}``, or ok False with ``error``
        one of not_found, bad_target, no_source, no_tools, remux_failed,
        write_failed. The caller owns the sentence the user reads.
        """
        return await asyncio.to_thread(self._save_memory_media_sync, game_id, memory_id, folder)

    def _find_memory(self, game_id, memory_id: str):
        for memory in self.memories_store.load_for_game(game_id).get("memories", []):
            if memory.get("id") == memory_id:
                return self._titled(memory)
        return None

    def _save_memory_bookmark_clip_sync(self, game_id, memory_id: str, bookmark_id: str, folder: str):
        destination_dir = Path(str(folder or "").strip())
        if not destination_dir.is_dir():
            return {"ok": False, "error": "bad_target"}

        memory = self._find_memory(game_id, memory_id)
        if memory is None:
            return {"ok": False, "error": "not_found"}

        video = memory.get("video") or {}
        if not video.get("clipId") and not video.get("path"):
            return {"ok": False, "error": "no_source"}

        bookmarks = memory.get("bookmarks") or []
        found = -1
        for position, row in enumerate(bookmarks):
            if row.get("id") == bookmark_id:
                found = position
                break
        if found < 0:
            return {"ok": False, "error": "not_found"}

        start = float(bookmarks[found]["mediaTime"])
        in_point = max(to_int(video.get("startMs"), 0), 0) / 1000.0
        if found + 1 < len(bookmarks):
            end = float(bookmarks[found + 1]["mediaTime"])
        else:
            end = in_point + max(to_int(video.get("durationMs"), 0), 0) / 1000.0
        span = end - start
        if span < _MIN_SNIPPET_SECONDS:
            return {"ok": False, "error": "too_short"}

        if not memories_clips.tools_available():
            return {"ok": False, "error": "no_tools"}

        inputs = self._clip_inputs(video)
        if inputs is None:
            return {"ok": False, "error": "no_source"}
        video_input, audio_input = inputs

        label = str(bookmarks[found].get("name") or "").strip()
        if not label:
            label = f"[{_clip_moment(start - in_point)}-{_clip_moment(end - in_point)}]"
        name = memories_export.export_name(
            memory.get("gameTitle"), memory.get("capturedAt"), ".mp4", label
        )
        target = memories_capture.unique_destination(destination_dir, name)

        scratch = self.memories_save_scratch_dir / f"snippet-{memory['id']}"
        memories_clips.discard_copy(scratch)
        try:
            built = memories_clips.trim_clip(
                video_input, audio_input, scratch / memories_clips.CLIP_NAME, start, span
            )
            if not built["ok"]:
                return {"ok": False, "error": "trim_failed"}
            placed = memories_export.place(scratch / memories_clips.CLIP_NAME, target)
        finally:
            memories_clips.discard_copy(scratch)

        if not placed["ok"]:
            return {"ok": False, "error": "write_failed"}
        return {"ok": True, "name": target.name}

    def _clip_inputs(self, video):
        owned = str(video.get("path") or "")
        if owned and video.get("kind") == "mp4":
            source = self.memories_store.video_path(owned) / memories_clips.CLIP_NAME
            if not source.is_file():
                return None
            return str(source), ""

        if owned:
            session = self.memories_store.video_path(owned)
        else:
            clip_folder = memories_clips.clip_dir(str(video.get("clipId") or ""), self.user_home)
            session = memories_clips.session_dir(clip_folder) if clip_folder is not None else None
        if session is None or not session.is_dir():
            return None
        video_input = memories_clips.segment_source(session, 0)
        if not video_input:
            return None
        return video_input, memories_clips.segment_source(session, 1)

    def _save_memory_media_sync(self, game_id, memory_id: str, folder: str):
        destination_dir = Path(str(folder or "").strip())
        if not destination_dir.is_dir():
            return {"ok": False, "error": "bad_target"}

        memory = self._find_memory(game_id, memory_id)
        if memory is None:
            return {"ok": False, "error": "not_found"}

        video = memory.get("video") or {}
        if video.get("clipId") or video.get("path"):
            return self._save_memory_clip(memory, video, destination_dir)
        return self._save_memory_picture(memory, destination_dir)

    def _save_memory_picture(self, memory, destination_dir: Path):
        source = self.memories_store.picture_path(memory["path"])
        if not source.is_file():
            return {"ok": False, "error": "no_source"}

        name = memories_export.export_name(
            memory.get("gameTitle"), memory.get("capturedAt"), source.suffix or ".jpg"
        )
        target = memories_capture.unique_destination(destination_dir, name)
        placed = memories_export.place(source, target)
        if not placed["ok"]:
            return {"ok": False, "error": "write_failed"}
        return {"ok": True, "name": target.name}

    def _save_memory_clip(self, memory, video, destination_dir: Path):
        name = memories_export.export_name(
            memory.get("gameTitle"), memory.get("capturedAt"), ".mp4"
        )
        target = memories_capture.unique_destination(destination_dir, name)

        owned = str(video.get("path") or "")
        if owned and video.get("kind") == "mp4":
            source = self.memories_store.video_path(owned) / memories_clips.CLIP_NAME
            if not source.is_file():
                return {"ok": False, "error": "no_source"}
            placed = memories_export.place(source, target)
            return {"ok": True, "name": target.name} if placed["ok"] else {"ok": False, "error": "write_failed"}

        if owned:
            session = self.memories_store.video_path(owned)
        else:
            clip_folder = memories_clips.clip_dir(str(video.get("clipId") or ""), self.user_home)
            session = memories_clips.session_dir(clip_folder) if clip_folder is not None else None
        if session is None or not session.is_dir():
            return {"ok": False, "error": "no_source"}

        if not memories_clips.tools_available():
            return {"ok": False, "error": "no_tools"}

        scratch = self.memories_save_scratch_dir / f"save-{memory['id']}"
        memories_clips.discard_copy(scratch)
        try:
            built = memories_clips.remux_session(session, scratch)
            if not built["ok"]:
                # A folder of segments is not something anybody can upload, so a
                return {"ok": False, "error": "remux_failed"}
            placed = memories_export.place(scratch / memories_clips.CLIP_NAME, target)
        finally:
            memories_clips.discard_copy(scratch)

        if not placed["ok"]:
            return {"ok": False, "error": "write_failed"}
        return {"ok": True, "name": target.name}

    async def prepare_memory_share(self, game_id=None, memory_id: str = "", start_s=0, end_s=0, overlay: str = ""):
        return await asyncio.to_thread(
            self._prepare_memory_share_sync, game_id, memory_id, start_s, end_s, overlay
        )

    async def cancel_memory_share(self):
        cancel = self._memory_share_cancel
        if cancel is not None:
            cancel.set()
        return {"ok": True}

    async def discard_memory_share(self, path: str = ""):
        return await asyncio.to_thread(self._discard_memory_share_sync, path)

    async def probe_memory_share(self, game_id=None, memory_id: str = ""):
        return await asyncio.to_thread(self._probe_memory_share_sync, game_id, memory_id)

    def _prepare_memory_share_sync(self, game_id, memory_id, start_s, end_s, overlay=""):
        cancel = threading.Event()
        previous = self._memory_share_cancel
        self._memory_share_cancel = cancel
        if previous is not None:
            previous.set()

        with self._memory_share_lock:
            if cancel.is_set():
                return {"ok": False, "error": "cancelled"}
            memories_clips.discard_copy(self.memories_share_scratch_dir)

            pill = memories_share.decode_pill(overlay)
            if pill is None:
                return {"ok": False, "error": "bad_overlay"}

            memory = self._find_memory(game_id, str(memory_id or ""))
            if memory is None:
                return {"ok": False, "error": "not_found"}

            cfg = self.settings_store.load_config()
            low_priority = self.settings_store.get_memories_encode_priority(cfg) == "low"
            video = memory.get("video") or {}
            if video.get("clipId") or video.get("path"):
                preset = memories_share.PRESETS[self.settings_store.get_memories_share_quality(cfg)]
                result = self._share_clip(memory, video, start_s, end_s, preset, pill, low_priority, cancel)
            else:
                result = self._share_picture(memory, pill, low_priority, cancel)

            if result["ok"] and cancel.is_set():
                result = {"ok": False, "error": "cancelled"}

            if not result["ok"]:
                memories_clips.discard_copy(self.memories_share_scratch_dir)

        if result["ok"]:
            decky.logger.info(
                "memories: a %s is ready to share, %s MB%s",
                result["kind"], round(result["sizeBytes"] / (1024 * 1024), 2),
                " after an encode" if result["encoded"] else "",
            )
        elif result["error"] != "cancelled":
            decky.logger.warning("memories: preparing a share failed (%s)", result["error"])
        return result

    def _share_scratch(self):
        folder = self.memories_share_scratch_dir / str(time.time_ns())
        try:
            ensure_dir(folder)
        except OSError as e:
            decky.logger.warning("memories: couldn't prepare the share folder (%s)", type(e).__name__)
            return None
        return folder

    def _share_pill(self, scratch: Path, pill: bytes):
        path = scratch / "pill.png"
        try:
            write_file_atomic(path, pill)
        except OSError as e:
            decky.logger.warning("memories: couldn't write the share overlay (%s)", type(e).__name__)
            return None
        return path

    def _share_picture(self, memory, pill: bytes, low_priority: bool, cancel):
        source = self.memories_store.picture_path(memory["path"])
        try:
            size = source.stat().st_size
        except OSError:
            return {"ok": False, "error": "no_source"}

        if size <= memories_share.TARGET_BYTES and not pill:
            return {"ok": True, "path": str(source), "kind": "screenshot", "sizeBytes": size, "encoded": False}

        if not memories_clips.tools_available():
            return {"ok": False, "error": "no_tools"}
        scratch = self._share_scratch()
        if scratch is None:
            return {"ok": False, "error": "write_failed"}

        if pill:
            pill_path = self._share_pill(scratch, pill)
            if pill_path is None:
                return {"ok": False, "error": "write_failed"}
            stamped = memories_share.stamp_picture(
                source, pill_path,
                lambda suffix: scratch / memories_export.export_name(memory.get("gameTitle"), memory.get("capturedAt"), suffix),
                low_priority, cancel,
            )
            if not stamped["ok"]:
                return {"ok": False, "error": stamped["error"]}
            return {"ok": True, "path": str(stamped["path"]), "kind": "screenshot", "sizeBytes": stamped["bytes"], "encoded": True}

        target = scratch / memories_export.export_name(
            memory.get("gameTitle"), memory.get("capturedAt"), ".jpg"
        )
        shrunk = memories_share.shrink_picture(source, target, low_priority, cancel)
        if not shrunk["ok"]:
            return {"ok": False, "error": shrunk["error"]}
        return {"ok": True, "path": str(target), "kind": "screenshot", "sizeBytes": shrunk["bytes"], "encoded": True}

    def _share_clip(self, memory, video, start_s, end_s, preset: str, pill: bytes, low_priority: bool, cancel):
        in_point = max(to_int(video.get("startMs"), 0), 0) / 1000.0
        clip_end = in_point + max(to_int(video.get("durationMs"), 0), 0) / 1000.0
        start = max(to_float(start_s, in_point), in_point)
        end = min(to_float(end_s, clip_end), clip_end)
        span = end - start
        if span > memories_share.MAX_PART_SECONDS + 0.01:
            return {"ok": False, "error": "too_long"}
        if span < _MIN_SNIPPET_SECONDS:
            return {"ok": False, "error": "too_short"}

        if not memories_clips.tools_available():
            return {"ok": False, "error": "no_tools"}
        inputs = self._clip_inputs(video)
        if inputs is None:
            return {"ok": False, "error": "no_source"}
        scratch = self._share_scratch()
        if scratch is None:
            return {"ok": False, "error": "write_failed"}

        target = scratch / memories_export.export_name(
            memory.get("gameTitle"), memory.get("capturedAt"), ".mp4"
        )
        start = memories_share.frame_at(inputs[0], start)
        span = end - start
        pill_path = None
        if pill:
            pill_path = self._share_pill(scratch, pill)
            if pill_path is None:
                return {"ok": False, "error": "write_failed"}
        else:
            shipped = self._share_clip_as_is(video, inputs, start, end, target, scratch)
            if shipped is not None:
                return shipped
        if cancel.is_set():
            return {"ok": False, "error": "cancelled"}

        encoded = memories_share.encode_part(
            inputs[0], inputs[1], start, span, target, scratch, preset, low_priority, cancel, pill_path
        )
        if not encoded["ok"]:
            return {"ok": False, "error": encoded["error"]}
        return {"ok": True, "path": str(target), "kind": "clip", "sizeBytes": encoded["bytes"], "encoded": True}

    def _share_clip_as_is(self, video, inputs, start, end, target: Path, scratch: Path):
        video_input, audio_input = inputs
        seconds = max(to_int(video.get("durationMs"), 0), 0) / 1000.0
        size = max(to_int(video.get("sizeBytes"), 0), 0)
        if end - start > memories_share.original_up_to(size, seconds):
            return None
        if not memories_share.source_plays_as_is(video_input, audio_input):
            return None
        keyframe = memories_share.keyframe_at(video_input, start)
        if keyframe is None:
            return None

        cut = scratch / "cut.mp4"
        built = memories_clips.trim_clip(video_input, audio_input, cut, keyframe + 0.001, end - keyframe)
        if not built["ok"]:
            return None
        info = memories_share.probe(str(cut))
        fits = (
            info is not None
            and memories_share.plays_as_is(info["video"], info["audio"])
            and built["bytes"] <= memories_share.TARGET_BYTES
        )
        try:
            if fits:
                cut.rename(target)
                return {"ok": True, "path": str(target), "kind": "clip", "sizeBytes": built["bytes"], "encoded": False}
            cut.unlink()
        except OSError:
            pass
        return None

    def _discard_memory_share_sync(self, path):
        folder = Path(str(path or "")).parent
        if folder.parent != self.memories_share_scratch_dir or not folder.name.isdigit():
            return {"ok": True}
        memories_clips.discard_copy(folder)
        return {"ok": True}

    def _probe_memory_share_sync(self, game_id, memory_id):
        memory = self._find_memory(game_id, str(memory_id or ""))
        if memory is None:
            return {"ok": False, "error": "not_found"}
        cfg = self.settings_store.load_config()
        username = str(cfg.get("username") or "").strip()
        wanted = norm_game_id(game_id)
        console_name = ""
        for row in self.memories_store.games_with_memories().get("games", []):
            if row.get("gameId") == wanted:
                console_name = str(row.get("consoleName") or "")
                break
        known = {
            "username": username,
            "consoleName": console_name,
            "credit": self.settings_store.get_memories_share_credit(cfg),
            "stampName": self.settings_store.get_memories_share_stamp_name(cfg),
            "stampBadge": self.settings_store.get_memories_share_stamp_badge(cfg),
        }
        video = memory.get("video") or {}
        if not video.get("clipId") and not video.get("path"):
            return {"ok": True, **known, "originalUpTo": 0}
        if not memories_clips.tools_available():
            return {"ok": False, "error": "no_tools", **known}
        inputs = self._clip_inputs(video)
        if inputs is None:
            return {"ok": False, "error": "no_source", **known}

        if not memories_share.source_plays_as_is(inputs[0], inputs[1]):
            return {"ok": True, **known, "originalUpTo": 0}
        seconds = max(to_int(video.get("durationMs"), 0), 0) / 1000.0
        size = max(to_int(video.get("sizeBytes"), 0), 0)
        return {"ok": True, **known, "originalUpTo": memories_share.original_up_to(size, seconds)}

    async def delete_all_memories(self):
        result = await asyncio.to_thread(self.memories_store.delete_all)
        decky.logger.info("memories: deleted all %s for this account", result.get("removed", 0))
        return result

    async def load_memory_view_prefs(self):
        return await asyncio.to_thread(self._load_view_prefs_sync)

    def _load_view_prefs_sync(self):
        prefs = self.memories_store.load_view_prefs()
        for key in ("lastGameId", "seededForGameId"):
            prefs[key] = self.non_ra_index.resolve(prefs[key])
        return prefs

    async def save_memory_view_prefs(
        self,
        grid_columns=None,
        date_order=None,
        last_game_id=None,
        seeded_for_game_id=None,
        last_tag_filter=None,
        last_color_filter=None,
        last_media_filter=None,
        tag_sort=None,
        last_page_index=None,
    ):
        return await asyncio.to_thread(
            self._save_view_prefs_sync,
            grid_columns,
            date_order,
            last_game_id,
            seeded_for_game_id,
            last_tag_filter,
            last_color_filter,
            last_media_filter,
            tag_sort,
            last_page_index,
        )

    def _save_view_prefs_sync(
        self,
        grid_columns,
        date_order,
        last_game_id,
        seeded_for_game_id,
        last_tag_filter,
        last_color_filter,
        last_media_filter,
        tag_sort,
        last_page_index,
    ):
        return self.memories_store.save_view_prefs(
            grid_columns=grid_columns,
            date_order=date_order,
            last_game_id=last_game_id,
            seeded_for_game_id=seeded_for_game_id,
            last_tag_filter=last_tag_filter,
            last_color_filter=last_color_filter,
            last_media_filter=last_media_filter,
            tag_sort=tag_sort,
            last_page_index=last_page_index,
        )

    async def adopt_screenshot(self, path: str = "", app_id=0, created_at=0, screenshot_game_id: str = ""):
        """File one of Steam's screenshots as a memory.

        Called from the screenshot notification with everything already in hand:
        the absolute path Steam resolved, the appid of the app that was running,
        the capture time, and the id off the event itself.

        ``screenshot_game_id`` is the event's own id, which is the running
        appid's low 24 bits and is lossy. It is used only to address Steam's
        uncompressed copy, never to identify the game.

        Returns ``{"ok": False, "error": ...}`` for every decline, which the
        caller treats as "no memory" rather than as a failure. ``deleteSource``
        on a successful reply says whether the caller may remove Steam's copy.
        """
        refused = self._capture_refused(self.settings_store.load_config(), False)
        if refused:
            return {"ok": False, "error": refused}
        context = await self._capture_context(app_id)
        if context is None:
            return {"ok": False, "error": "front_end_off"}
        result = await self._adopt_when_free(
            self._adopt_screenshot_sync, path, app_id, created_at, screenshot_game_id, context
        )
        if result.get("ok"):
            self.milestones_service.record_event("memory_screenshot")
            self._schedule_memory_resolve(
                result.get("gameId"), memory_id=(result.get("memory") or {}).get("id") or "", app_id=app_id
            )
        return result

    async def adopt_clip(
        self,
        clip_id: str = "",
        game_id: str = "",
        recorded_at=0,
        duration_ms=0,
        file_size=0,
    ):
        """File one of Steam's saved clips as a memory.

        Called from the clip notification with the summary it carried.
        ``game_id`` is Steam's packed CGameID and ``recorded_at`` is the clip's
        own first frame.

        Two things land on disk: one poster frame in the pictures tree, and a
        copy of the clip's manifest and segments in the video tree. The record
        points at the copy, so it keeps working after Steam loses its own.

        Returns ``{"ok": False, "error": ...}`` for every decline, which the
        caller treats as "no memory" rather than as a failure.
        """
        refused = self._capture_refused(self.settings_store.load_config(), True)
        if refused:
            return {"ok": False, "error": refused}
        context = await self._capture_context(memories_clips.appid_from_game_id(game_id))
        if context is None:
            return {"ok": False, "error": "front_end_off"}
        result = await self._adopt_when_free(
            self._adopt_clip_sync, clip_id, game_id, recorded_at,
            duration_ms, file_size, context,
        )
        if result.get("ok"):
            if not result.get("duplicate"):
                self.milestones_service.record_event("memory_clip")
            self._schedule_memory_resolve(
                result.get("gameId"),
                forward_seconds=to_int(duration_ms, 0) // 1000,
                memory_id=(result.get("memory") or {}).get("id") or "",
                app_id=memories_clips.appid_from_game_id(game_id),
            )
        return result

    def _capture_refused(self, cfg, is_clip) -> str:
        if not self.settings_store.get_memories_auto_capture(cfg):
            return "disabled"
        if is_clip and not self.settings_store.get_memories_video(cfg):
            return "video_disabled"
        if (self.settings_store.get_battery_saver(cfg)
                and self.settings_store.get_battery_saver_disables_memories(cfg)):
            return "battery_saver"
        return ""

    async def _capture_context(self, app_id):
        payload = (await asyncio.to_thread(self.cache_store.load_payload)).get("payload") or {}
        try:
            captured = await asyncio.wait_for(
                asyncio.to_thread(self._captured_non_ra, to_int(app_id, 0)), CAPTURED_GAME_WAIT_SECONDS,
            )
            if captured is not None and not await self._ra_has_added(captured):
                if not self.settings_store.front_end_on(self.settings_store.load_config()):
                    return None
                payload = captured
        except Exception as e:
            decky.logger.warning("memories: couldn't look for the captured game (%s)", type(e).__name__)
        return {
            "gameId": payload.get("gameId"),
            "title": payload.get("title"),
            "consoleName": payload.get("consoleName"),
            "imageIcon": "" if is_non_ra_game(payload.get("gameId")) else payload.get("imageIcon"),
        }

    async def _ra_has_added(self, captured) -> bool:
        now = _boot_seconds()
        if self._memories_asked is None or now - self._memories_asked[1] >= _RESOLVE_COOLDOWN_SECONDS:
            self._memories_asked = (self._spawn_background_task(self.check_current_game()), now)
        try:
            await asyncio.wait_for(asyncio.shield(self._memories_asked[0]), CAPTURED_GAME_WAIT_SECONDS)
        except Exception as e:
            decky.logger.warning("memories: couldn't ask RetroAchievements about a capture (%s)", type(e).__name__)
        return await asyncio.to_thread(self._may_be_ra_game, captured["gameId"], captured["consoleId"])

    def _captured_non_ra(self, app_id):
        roms = self.multiplayer_service.running_roms(app_id) or steam_shortcuts.rom_candidates_for_app(app_id, self.user_home)
        shown = (self.cache_store.load_current_game() or {}).get("gameId")
        game_id = self.multiplayer_service.game_of_roms(roms, shown)
        if not is_non_ra_game(game_id):
            return None
        row = self._current_game_row(game_id, None)
        return self._non_ra_payload(game_id, row["title"], row["systemId"])

    def _memories_job_running(self) -> bool:
        return self.memories_transfer_service.running() or self.memories_video_service.running()

    def _memories_job_finished(self) -> None:
        loop = self._asyncio_loop
        if loop is None:
            return
        try:
            loop.call_soon_threadsafe(self._memories_job_ended.set)
        except RuntimeError:
            pass

    async def _adopt_when_free(self, work, *args):
        while True:
            async with self._memories_adopt_lock:
                if not self._memories_job_running():
                    return await asyncio.to_thread(work, *args)
            while self._memories_job_running():
                self._memories_job_ended.clear()
                await self._memories_job_ended.wait()

    def _schedule_memory_resolve(self, game_id, forward_seconds: int = 0, memory_id: str = "", app_id=0) -> None:
        """Ask for the context behind a fresh capture, twice over.

        A forced game check runs straight away unless one just did, because the
        unlock the picture is of may not have reached the plugin yet. A second
        check is scheduled for the far edge of the capture's forward window, so
        an achievement popping eight seconds after the shutter still lands. A
        later capture pushes that pending check out rather than queueing another,
        which is what keeps a burst of ten screenshots to two checks.
        """
        if not is_ra_game(norm_game_id(game_id)):
            return

        if memory_id:
            self._memories_switch_pending[str(memory_id)] = (norm_game_id(game_id), to_int(app_id, 0))

        now = _boot_seconds()
        if now - self._memories_last_resolve_at >= _RESOLVE_COOLDOWN_SECONDS:
            self._memories_last_resolve_at = now
            self._spawn_background_task(self._memories_check_and_resolve(game_id))

        pending = self._memories_deferred_resolve
        if pending is not None and not pending.done():
            pending.cancel()
        self._memories_deferred_resolve = self._spawn_background_task(
            self._memories_deferred_check(game_id, forward_seconds)
        )

    async def _memories_deferred_check(self, game_id, forward_seconds: int = 0) -> None:
        delay = (
            memories_resolver.FORWARD_SKEW_SECONDS
            + memories_resolver.SETTLE_SLACK_SECONDS
            + max(int(forward_seconds or 0), 0)
            + 1
        )
        try:
            await asyncio.sleep(delay)
        except asyncio.CancelledError:
            return
        self._memories_last_resolve_at = _boot_seconds()
        waited = list(self._memories_switch_pending)
        await self._memories_check_and_resolve(game_id)
        for memory_id in waited:
            self._memories_switch_pending.pop(memory_id, None)

    async def _memories_check_and_resolve(self, game_id) -> None:
        try:
            result = await self.check_current_game()
            await self._follow_game_switch(result)
        except Exception as e:
            decky.logger.warning("memories: game check for the resolver failed (%s)", type(e).__name__)
        await self.resolve_pending_memories(game_id)

    async def _follow_game_switch(self, result) -> None:
        current = norm_game_id((result or {}).get("currentGameId"))
        cached = norm_game_id((result or {}).get("cachedGameId"))
        waiting = {
            memory_id: (game_id, app_id)
            for memory_id, (game_id, app_id) in self._memories_switch_pending.items()
            if game_id is not None and game_id > 0 and game_id != current
        }
        if current is None or current <= 0 or not waiting:
            return
        named = await asyncio.to_thread(self._shortcut_game_ids, {app_id for _, app_id in waiting.values()}, current)
        if named and current not in named:
            decky.logger.info(
                "memories: RA reports game %s but the running shortcut is game %s, so the capture stays where it was",
                current, ",".join(str(game_id) for game_id in sorted(named)),
            )
            return
        if cached != current:
            refreshed = await self.refresh_current_game()
            payload = (refreshed or {}).get("payload") or {}
            waiting = {memory_id: entry for memory_id, entry in waiting.items()
                       if memory_id in self._memories_switch_pending}
            if not waiting:
                return
        else:
            payload = (await asyncio.to_thread(self.cache_store.load_payload) or {}).get("payload") or {}
        if norm_game_id(payload.get("gameId")) != current:
            return
        app_id = next(iter(waiting.values()))[1]
        title = await asyncio.to_thread(
            memories_capture.resolve_title, app_id, payload.get("title"), self.multiplayer_service.running_roms,
            self.user_home,
        )
        moved = 0
        for memory_id, (game_id, _) in waiting.items():
            self._memories_switch_pending.pop(memory_id, None)
            got = await self.move_memory(
                game_id,
                memory_id,
                current,
                game_title=title,
                console_name=str(payload.get("consoleName") or "").strip(),
                image_icon=str(payload.get("imageIcon") or "").strip(),
            )
            if (got or {}).get("ok"):
                moved += 1
        decky.logger.info(
            "memories: the game changed to %s, %d of %d capture(s) moved",
            current, moved, len(waiting),
        )
        await self.resolve_pending_memories(current)

    def _shortcut_game_ids(self, app_ids, current=None) -> set:
        found = set()
        for app_id in app_ids:
            if not app_id:
                continue
            try:
                identity = self.cheevo_check_service.identify(
                    steam_shortcuts.rom_candidates_for_app(app_id, self.user_home)
                )
            except Exception as e:
                decky.logger.warning("memories: couldn't name the running shortcut (%s)", type(e).__name__)
                continue
            game_id = norm_game_id((identity or {}).get("gameId"))
            if game_id is not None:
                found.add(self._memories_game(game_id, current)["gameId"])
        return found

    def _memories_game(self, game_id: int, base_id=None) -> dict:
        strip = self.set_index.sets_for(game_id, base_id)
        if not strip or strip[0]["gameId"] == game_id:
            return {"gameId": game_id}
        return strip[0]

    async def resolve_pending_memories(self, game_id=None):
        """Fill in progress and bound achievements for one game's memories.

        Safe to call at any time and from any path: it walks whatever is still
        pending, binds what the achievement list supports, and leaves the rest
        alone. Running it twice changes nothing.
        """
        try:
            return await asyncio.to_thread(self._resolve_pending_sync, game_id)
        except Exception as e:
            decky.logger.warning("memories: resolving context failed (%s)", type(e).__name__)
            return {"ok": False, "updated": 0}

    def _resolve_pending_sync(self, game_id):
        wanted = norm_game_id(game_id)
        if wanted is None:
            return {"ok": True, "updated": 0}

        pending = self.memories_store.pending_memories(wanted)
        if not pending:
            return {"ok": True, "updated": 0}

        payload = (self.cache_store.load_payload() or {}).get("payload") or {}
        if norm_game_id(payload.get("gameId")) != wanted:
            return {"ok": True, "updated": 0}

        achievements = payload.get("achievements") or []
        others = self._other_sets_achievements(wanted)
        now = int(time.time())
        resolved = {
            memory["id"]: memories_resolver.resolve(
                achievements,
                memory["capturedAt"],
                now=now,
                back=self._memory_back_window(memory),
                forward=self._memory_forward_window(memory),
                others=others,
            )
            for memory in pending
        }

        if not resolved:
            return {"ok": True, "updated": 0}
        result = self.memories_store.apply_resolution(wanted, resolved)
        had = {memory["id"] for memory in pending if memory.get("achievements")}
        moments = sum(1 for memory_id, patch in resolved.items()
                      if memory_id not in had and (patch or {}).get("achievements"))
        if result.get("ok") and moments:
            self.milestones_service.record_event("memory_moment", count=moments)
        before = {memory["id"]: len(memory.get("achievements") or []) for memory in pending}
        for floor, kind in ((2, "memory_moment_multi"), (3, "memory_moment_triple")):
            crossed = sum(1 for memory_id, patch in resolved.items()
                          if before.get(memory_id, 0) < floor <= len((patch or {}).get("achievements") or []))
            if result.get("ok") and crossed:
                self.milestones_service.record_event(kind, count=crossed)
        return result

    def _other_sets_achievements(self, game_id: int) -> list:
        found = []
        try:
            user = self._active_ra_user(self.settings_store.load_config())
            for row in self.set_index.sets_for(game_id):
                if row["gameId"] == game_id:
                    continue
                payload = self.friends_service.cached_game_payload(user, row["gameId"]) or {}
                found.extend(achievement for achievement in payload.get("achievements") or []
                             if isinstance(achievement, dict))
        except Exception as e:
            decky.logger.warning("memories: couldn't read %s's other sets (%s)", game_id, type(e).__name__)
        return found

    def _memory_forward_window(self, memory) -> int:
        """How far past its own moment a memory still binds an unlock.

        A screenshot is one instant and gets the skew alone. A clip runs for its
        whole length, so an achievement popping in the middle of it belongs to
        it just as much as one popping on the first frame.
        """
        video = memory.get("video") or {}
        span = to_int(video.get("durationMs"), 0) // 1000
        return memories_resolver.FORWARD_SKEW_SECONDS + max(span, 0)

    def _memory_back_window(self, memory) -> int:
        if memory.get("video"):
            return memories_resolver.FORWARD_SKEW_SECONDS
        return memories_resolver.BACK_SECONDS

    def _adopt_screenshot_sync(self, path: str, app_id, created_at, screenshot_game_id, payload):
        cfg = self.settings_store.load_config()
        refused = self._capture_refused(cfg, False)
        if refused:
            return {"ok": False, "error": refused}

        indexed = Path(str(path or "").strip())
        if not indexed.is_absolute() or not indexed.is_file():
            return {"ok": False, "error": "no_source"}

        twin = memories_capture.uncompressed_twin(indexed, screenshot_game_id)
        source = twin if twin is not None and memories_capture.looks_complete(twin) else indexed

        running = to_int(app_id, 0)
        if not running:
            decky.logger.warning(
                "memories: a screenshot arrived with no running appid, so there is nothing to file it under"
            )
            return {"ok": False, "error": "no_app"}
        if not memories_capture.is_non_steam_shortcut(running, self.user_home):
            return {"ok": False, "error": "steam_game"}

        game_id = norm_game_id(payload.get("gameId"))
        title = memories_capture.resolve_title(
            running, payload.get("title"), self.multiplayer_service.running_roms, self.user_home
        )
        console_name = str(payload.get("consoleName") or "").strip()
        image_icon = str(payload.get("imageIcon") or "").strip()
        if game_id is None:
            game_id = MISC_GAME_ID

        if self.memories_store.game_file_is_newer(game_id):
            return {"ok": False, "error": "newer_schema"}

        try:
            folder = self.memories_store.ensure_picture_dir(game_id)
        except OSError as e:
            decky.logger.error("memories: couldn't prepare the picture folder (%s)", type(e).__name__)
            return {"ok": False, "error": "write_failed"}

        destination = memories_capture.copy_into(source, folder)
        if destination is None:
            return {"ok": False, "error": "write_failed"}

        final = self._transcode_if_png(destination)

        root = self.memories_store.pictures_root()
        try:
            relative = str(final.relative_to(root))
        except ValueError:
            return {"ok": False, "error": "write_failed"}

        added = self.memories_store.add_memory(
            game_id,
            path=relative,
            captured_at=to_int(created_at, 0),
            app_id=running,
            game_title=title,
            console_name=console_name,
            image_icon=image_icon,
            source="steam",
        )
        if not added.get("ok"):
            return added

        memory = added["memory"]
        self._thumbnail_for(game_id, memory["path"], final)

        delete_source = (
            self.settings_store.get_memories_delete_source(cfg)
            and memories_capture.looks_complete(final)
        )
        if delete_source and twin is not None:
            try:
                twin.unlink()
            except OSError as e:
                decky.logger.warning(
                    "memories: couldn't remove the uncompressed copy (%s)", type(e).__name__
                )

        decky.logger.info("memories: filed %s under game %s", final.name, game_id)
        return {
            "ok": True,
            "gameId": game_id,
            "memory": memory,
            "deleteSource": delete_source,
        }

    def _adopt_clip_sync(self, clip_id, game_id, recorded_at, duration_ms, file_size, payload):
        cfg = self.settings_store.load_config()
        refused = self._capture_refused(cfg, True)
        if refused:
            return {"ok": False, "error": refused}

        running = memories_clips.appid_from_game_id(game_id)
        if not running:
            return {"ok": False, "error": "no_app"}
        if not memories_capture.is_non_steam_shortcut(running, self.user_home):
            return {"ok": False, "error": "steam_game"}

        clip_path = memories_clips.clip_dir(clip_id, self.user_home)
        if clip_path is None:
            decky.logger.warning("memories: clip %s is not under any recording folder", clip_id)
            return {"ok": False, "error": "no_source"}

        session = memories_clips.session_dir(clip_path)
        if session is None:
            return {"ok": False, "error": "no_source"}

        period_start_ms, _presentation_ms = memories_clips.manifest_timing(session)
        span_ms = to_int(duration_ms, 0)
        start_ms = memories_clips.in_point_ms(period_start_ms)

        ra_game_id = norm_game_id(payload.get("gameId"))
        title = memories_capture.resolve_title(
            running, payload.get("title"), self.multiplayer_service.running_roms, self.user_home
        )
        console_name = str(payload.get("consoleName") or "").strip()
        image_icon = str(payload.get("imageIcon") or "").strip()
        if ra_game_id is None:
            ra_game_id = MISC_GAME_ID

        if self.memories_store.game_file_is_newer(ra_game_id):
            return {"ok": False, "error": "newer_schema"}

        for memory in self.memories_store.load_for_game(ra_game_id).get("memories", []):
            if (memory.get("video") or {}).get("clipId") == clip_id:
                decky.logger.info("memories: clip %s is already filed, leaving it", clip_id)
                return {
                    "ok": True,
                    "gameId": ra_game_id,
                    "memory": memory,
                    "deleteClip": False,
                    "duplicate": True,
                }

        picked = self.settings_store.get_memories_video_path(cfg)
        if not memories_video_service.root_available(self.memories_store.videos_root(), picked != ""):
            decky.logger.warning("memories: clip %s stays in Steam, the video drive is not connected", clip_id)
            return {"ok": False, "error": "root_missing"}

        try:
            folder = self.memories_store.ensure_picture_dir(ra_game_id)
        except OSError as e:
            decky.logger.error("memories: couldn't prepare the picture folder (%s)", type(e).__name__)
            return {"ok": False, "error": "write_failed"}

        destination = memories_capture.unique_destination(folder, memories_clips.poster_name(clip_id))
        if not memories_clips.make_poster(session, start_ms, span_ms, destination):
            return {"ok": False, "error": "no_poster"}

        root = self.memories_store.pictures_root()
        try:
            relative = str(destination.relative_to(root))
        except ValueError:
            return {"ok": False, "error": "write_failed"}

        owned = self._copy_clip_sync(
            ra_game_id, clip_id, session, self.settings_store.get_memories_remux(cfg)
        )
        if not owned["ok"]:
            try:
                destination.unlink()
            except OSError:
                pass
            return {"ok": False, "error": "copy_failed"}

        video_start_ms = start_ms
        if owned["kind"] == "mp4":
            video_start_ms = max(start_ms - owned["mediaStartMs"], 0)

        added = self.memories_store.add_memory(
            ra_game_id,
            path=relative,
            captured_at=to_int(recorded_at, 0),
            app_id=running,
            game_title=title,
            console_name=console_name,
            image_icon=image_icon,
            source="steam",
            video={
                "clipId": clip_id,
                "sessionId": session.name,
                "path": owned["path"],
                "startMs": video_start_ms,
                "durationMs": span_ms,
                "sizeBytes": owned["bytes"] or to_int(file_size, 0),
                "kind": owned["kind"],
            },
        )
        if not added.get("ok"):
            memories_clips.discard_copy(owned["folder"])
            return added

        memory = added["memory"]
        self._thumbnail_for(ra_game_id, memory["path"], destination)

        decky.logger.info(
            "memories: filed clip %s under game %s, %s MB copied",
            clip_id, ra_game_id, round(owned["bytes"] / (1024 * 1024), 1),
        )
        return {
            "ok": True,
            "gameId": ra_game_id,
            "memory": memory,
            "deleteClip": self.settings_store.get_memories_delete_steam_clip(cfg),
        }

    def _copy_clip_sync(self, game_id, clip_id: str, session: Path, remux: bool = True) -> dict:
        """Take a clip into this account's video tree, remuxing it if it can.

        Returns ``{"ok", "path", "folder", "bytes", "kind", "mediaStartMs"}``.
        ``path`` is relative to the video root, so the files travel with the
        root rather than being pinned to the home directory they were written
        under, and ``kind`` says which of the two shapes landed.

        The remux is one fragmented MP4 with an index, which is what lets
        playback ask for a second of video rather than a whole segment. It moves
        no pixels and no samples, so the only thing at stake is addressing, and
        anything at all going wrong falls back to copying Steam's own files
        across unchanged. A clip is never lost to a remux that would not run.

        ``remux`` False takes that same fallback deliberately, which is what the
        setting is for: both shapes play, so turning it off costs startup time
        rather than the clip.
        """
        try:
            folder = self.memories_store.ensure_video_dir(game_id, clip_id)
        except (OSError, ValueError) as e:
            decky.logger.error("memories: couldn't prepare the video folder (%s)", type(e).__name__)
            return {"ok": False, "path": "", "folder": None, "bytes": 0, "kind": "", "mediaStartMs": 0}

        remuxed = (
            memories_clips.remux_session(session, folder)
            if remux
            else {"ok": False, "bytes": 0, "mediaStartMs": 0}
        )
        result = remuxed if remuxed["ok"] else memories_clips.copy_session(session, folder)
        if not result["ok"]:
            return {"ok": False, "path": "", "folder": folder, "bytes": 0, "kind": "", "mediaStartMs": 0}

        try:
            relative = str(folder.relative_to(self.memories_store.videos_root()))
        except ValueError:
            memories_clips.discard_copy(folder)
            decky.logger.error("memories: the clip copy landed outside the video root")
            return {"ok": False, "path": "", "folder": folder, "bytes": 0, "kind": "", "mediaStartMs": 0}

        return {
            "ok": True,
            "path": relative,
            "folder": folder,
            "bytes": result["bytes"],
            "kind": "mp4" if remuxed["ok"] else "dash",
            "mediaStartMs": result.get("mediaStartMs", 0),
        }

    def _transcode_if_png(self, destination: Path) -> Path:
        """Re-encode a freshly copied PNG as lossless WebP, or leave it alone.

        Returns the path the record should name. Every failure returns the
        original, so the picture is always on disk under the path handed back.
        """
        if destination.suffix.lower() not in memories_capture.TRANSCODE_SUFFIXES:
            return destination

        converted = destination.with_suffix(".webp")
        if converted.exists():
            return destination
        if not memories_thumbs.transcode_lossless(destination, converted):
            return destination
        if not memories_capture.looks_complete(converted):
            try:
                converted.unlink()
            except OSError:
                pass
            return destination

        try:
            destination.unlink()
        except OSError:
            pass
        return converted

    def _thumbnail_for(self, game_id, relative: str, source: Path) -> None:
        try:
            self.memories_store.ensure_thumb_dir(game_id)
        except OSError as e:
            decky.logger.warning("memories: couldn't prepare the thumbnail folder (%s)", type(e).__name__)
            return
        memories_thumbs.make_thumbnail(source, self.memories_store.thumb_path(game_id, relative))
