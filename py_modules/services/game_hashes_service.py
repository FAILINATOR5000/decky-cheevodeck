from pathlib import Path
from urllib.parse import unquote, urlparse

import errno
import http.client
import os
import re
import secrets
import shutil
import urllib.error
import urllib.request

import decky

from ra_client import build_user_agent
from utils import exclusive_file, frontend_error, open_dir, ssl_context, to_int


PATCH_HOSTS = ("github.com", "raw.githubusercontent.com", "retroachievements.org")

PATCH_TIMEOUT_SECONDS = 60
PATCH_MAX_REDIRECTS = 5
PATCH_CHUNK = 256 * 1024

PATCH_BAD_LINK = "bad_link"
PATCH_BAD_FOLDER = "bad_folder"
PATCH_NO_SPACE = "no_space"
PATCH_EXISTS = "exists"
PATCH_FAILED = "failed"
PATCH_CANCELED = "canceled"

_NO_SPACE_ERRNOS = (errno.ENOSPC, errno.EDQUOT, errno.EFBIG)

_UNSAFE_NAME = re.compile(r"[^A-Za-z0-9._ ()\[\]+-]")


def _write_error(exc) -> str:
    return PATCH_NO_SPACE if exc.errno in _NO_SPACE_ERRNOS else PATCH_BAD_FOLDER


class PatchDownloadError(Exception):
    def __init__(self, code, detail=""):
        super().__init__(detail or code)
        self.code = code


class _PatchRedirect(urllib.request.HTTPRedirectHandler):
    max_redirections = PATCH_MAX_REDIRECTS

    def __init__(self, checked):
        self._checked = checked

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if self._checked(newurl) is None:
            if fp is not None:
                fp.close()
            raise PatchDownloadError(PATCH_BAD_LINK, f"redirected to {newurl}")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


class GameHashesService:
    """Fetches the supported-hash set for a single game.

    The Game Overview "Supported Hashes" tab lists which ROM dumps are linked
    to a game, the tags RA files them under (no-intro, redump, rapatches and so
    on), and, for translations and hacks, a link to the compatibility patch. It
    is a single RA call with no pagination, so this stays a thin wrapper:
    fetch, reshape the rows for the frontend, hand back a dict. Game-keyed, so
    there is no user identity in here at all.

    There is intentionally no cache and no store. The set is small and the tab
    gets opened rarely, so a fresh fetch each time is cheaper than a cache that
    would have to be kept warm and swept.
    """

    def __init__(self, *, ra):
        self._ra = ra

    def get_game_hashes(self, web_api_key: str, game_id) -> dict:
        try:
            raw = self._ra.get_game_hashes(game_id, web_api_key)
        except Exception as exc:
            return {
                "results": [],
                "error": frontend_error("Couldn't load supported hashes.", exc),
            }

        raw_rows = []
        if isinstance(raw, dict):
            raw_rows = raw.get("Results") or raw.get("results") or []

        results = []
        for row in raw_rows:
            normalised = self._normalize_row(row)
            if normalised is not None:
                results.append(normalised)

        return {"results": results}

    def download_patch(self, url, dest_dir) -> dict:
        """Fetch one patch into a directory the user picked.

        Handing these links to the in-client browser does not work: it is
        sandboxed enough that the file grab fails and the download simply never
        lands. Pulling it here instead is the whole reason the tab stops being
        read-only.

        Everything below runs as root against a URL that came out of RA's API
        and a path that came out of the file picker, so both are treated as
        untrusted: host allowlist, no redirect off the allowlist, a size
        ceiling, and a filename scrubbed of anything that could climb out of
        the directory it is being written to.
        """
        target = self._checked_url(url)
        if target is None:
            return {"ok": False, "error": PATCH_BAD_LINK}

        folder = Path(str(dest_dir or "").strip())
        if not folder.is_dir():
            return {"ok": False, "error": PATCH_BAD_FOLDER}

        name = self._filename_for(target)
        path = folder / name
        if os.path.lexists(path):
            return {"ok": False, "error": PATCH_EXISTS}

        temp = f".cheevodeck-{secrets.token_hex(4)}.download"
        try:
            with exclusive_file(folder / temp, trusted=folder) as out:
                size = self.fetch_patch(target, out, space_in=folder)
            placed = self._place(folder, temp, name)
        except PatchDownloadError as exc:
            decky.logger.error("patch download failed (%s: %s)", exc.code, exc)
            return {"ok": False, "error": exc.code}
        except OSError as exc:
            decky.logger.error("couldn't write the patch to %s (%s)", path, exc)
            try:
                os.unlink(folder / temp)
            except OSError:
                pass
            return {"ok": False, "error": _write_error(exc)}
        except Exception as exc:
            decky.logger.error("patch download failed (%s: %s)", type(exc).__name__, exc)
            return {"ok": False, "error": PATCH_FAILED}
        if not placed:
            return {"ok": False, "error": PATCH_EXISTS}
        decky.logger.info("patch saved to %s (%d bytes)", path, size)
        return {"ok": True, "path": str(path), "name": path.name}

    def fetch_patch(self, url, out, *, space_in, progress=None, cancel=None) -> int:
        opener = urllib.request.build_opener(
            urllib.request.HTTPSHandler(context=ssl_context()), _PatchRedirect(self._checked_url)
        )
        request = urllib.request.Request(url, headers={"User-Agent": build_user_agent()})
        try:
            response = opener.open(request, timeout=PATCH_TIMEOUT_SECONDS)
        except urllib.error.HTTPError as exc:
            exc.close()
            code = PATCH_BAD_LINK if 300 <= exc.code < 400 else PATCH_FAILED
            raise PatchDownloadError(code, f"HTTP {exc.code}") from exc
        except (OSError, ValueError, http.client.HTTPException) as exc:
            raise PatchDownloadError(PATCH_FAILED, type(exc).__name__) from exc
        with response:
            total = to_int(response.headers.get("Content-Length"), -1)
            if total > 0:
                try:
                    free = shutil.disk_usage(space_in).free
                except OSError:
                    free = None
                if free is not None and free < total:
                    raise PatchDownloadError(PATCH_NO_SPACE, f"{total} bytes, {free} free")
            got = 0
            while True:
                if cancel is not None and cancel.is_set():
                    raise PatchDownloadError(PATCH_CANCELED)
                try:
                    chunk = response.read(PATCH_CHUNK)
                except (OSError, http.client.HTTPException) as exc:
                    raise PatchDownloadError(PATCH_FAILED, type(exc).__name__) from exc
                if not chunk:
                    break
                try:
                    out.write(chunk)
                except OSError as exc:
                    raise PatchDownloadError(_write_error(exc), str(exc)) from exc
                got += len(chunk)
                if progress is not None:
                    progress(got, total)
        if total >= 0 and got != total:
            raise PatchDownloadError(PATCH_FAILED, f"got {got} of {total} bytes")
        return got

    def _place(self, folder, temp, name) -> bool:
        dir_fd = open_dir(folder, folder)
        try:
            try:
                os.link(temp, name, src_dir_fd=dir_fd, dst_dir_fd=dir_fd, follow_symlinks=False)
            except FileExistsError:
                os.unlink(temp, dir_fd=dir_fd)
                return False
            except OSError as exc:
                if exc.errno not in (errno.EPERM, errno.EOPNOTSUPP, errno.ENOTSUP):
                    raise
                try:
                    os.stat(name, dir_fd=dir_fd, follow_symlinks=False)
                except FileNotFoundError:
                    os.replace(temp, name, src_dir_fd=dir_fd, dst_dir_fd=dir_fd)
                    return True
                os.unlink(temp, dir_fd=dir_fd)
                return False
            try:
                os.unlink(temp, dir_fd=dir_fd)
            except OSError:
                pass
            return True
        finally:
            os.close(dir_fd)

    def _checked_url(self, url):
        text = str(url or "").strip()
        if not text:
            return None
        parsed = urlparse(text)
        if parsed.scheme != "https" or parsed.hostname is None:
            return None
        host = parsed.hostname.lower()
        if not any(host == allowed or host.endswith("." + allowed) for allowed in PATCH_HOSTS):
            decky.logger.warning("refused a patch link pointing at %s", host)
            return None
        return text

    def _filename_for(self, url) -> str:
        raw = unquote(urlparse(url).path).rsplit("/", 1)[-1]
        cleaned = _UNSAFE_NAME.sub("_", os.path.basename(raw)).strip(". ")
        return cleaned or "patch.zip"

    def _normalize_row(self, row):
        if not isinstance(row, dict):
            return None

        md5 = str(row.get("MD5", row.get("md5", "")) or "").strip()
        if not md5:
            return None

        name = str(row.get("Name", row.get("name", "")) or "").strip()

        raw_labels = row.get("Labels", row.get("labels")) or []
        labels = []
        if isinstance(raw_labels, list):
            for label in raw_labels:
                text = str(label or "").strip()
                if text:
                    labels.append(text)

        patch_url = str(row.get("PatchUrl", row.get("patchUrl")) or "").strip() or None

        return {
            "md5": md5,
            "name": name,
            "labels": labels,
            "patchUrl": patch_url,
        }
