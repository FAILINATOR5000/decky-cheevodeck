import asyncio
import hashlib
import hmac
import os
import re
import secrets
import shlex
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path

import decky

import multiplayer_protocol as proto
import subprocess_util
from services import lobby_client
from services.stream_pipe import StreamPipe
from services.stream_setup import MOONLIGHT_APP, end_moonlight
from utils import child_owner


PAIR_POLL_SECONDS = 1.0
PAIR_GIVE_UP_SECONDS = 10
LIST_SECONDS = 10
GUEST_PAIR_RETRY_SECONDS = 10
PIPE_RETRY_SECONDS = 10
NOT_PAIRED = "has not been paired"
KILL_SECONDS = 10
SERVERINFO_PORT = 47989
SERVERINFO_SECONDS = 2
SERVERINFO_MAX = 64 * 1024
TURN_SECONDS = 15
TURN_POLL_SECONDS = 0.5
SPEED_SECONDS = 3
SPEED_CHUNK = 64 * 1024
SPEED_TIMEOUT = 30
SPEED_SHARE = 0.8

TIERS = ((800, 10000, 6000), (1080, 20000, 12000), (1440, 30000, None), (2160, 40000, None))
FLOOR_KBPS = TIERS[0][2]
CEILING_KBPS = TIERS[-1][1]
SPEED_CHECK_KBPS = TIERS[1][1]
UHD_STEPS = (2160, 1440, 1080)
UHD_SLACK = 8
UHD_MIN_KBPS = {2160: 30000, 1440: 22000}
LAN_FULL_GUESTS = 3
SPEED_CONNECTIONS = 4
STREAM_HEIGHT_MAX = 1080
ONLINE_PACKET_SIZE = 1024
STREAM_MBIT_DECLARED = 20
FORCE_RELAY = [False]


def stream_token(digest: bytes, label: str) -> str:
    return hmac.new(digest, ("stream|" + label).encode("ascii"), hashlib.sha256).hexdigest()


async def resolve_meet(server):
    if server is None:
        return None
    try:
        return await lobby_client.resolve(server[0], server[1])
    except (OSError, asyncio.TimeoutError):
        return None


def parse_screen(text: str):
    width, _sep, height = (text or "").partition("x")
    if not (width.isdigit() and height.isdigit()):
        return None
    width, height = int(width), int(height)
    return (width, height) if 0 < width <= 8192 and 0 < height <= 8192 else None


def stream_size(width: int, height: int, top: int = STREAM_HEIGHT_MAX):
    if width <= 0 or height <= 0:
        return 1280, 800
    if height > top:
        width = round(width * top / height)
        height = top
    return width - width % 2, height - height % 2


def uhd_top(height: int, host_size) -> int:
    tallest = min(height, host_size[1]) if host_size is not None else height
    return next((step for step in UHD_STEPS if step <= tallest + UHD_SLACK), STREAM_HEIGHT_MAX)


def tier_kbps(height: int, relayed: bool) -> int:
    rows = [row for row in TIERS if not relayed or row[2] is not None]
    for top, direct, relay in rows:
        if height <= top:
            return relay if relayed else direct
    return rows[-1][2] if relayed else rows[-1][1]


def _bare(address: str) -> str:
    return address[7:] if address.startswith("::ffff:") else address


PEER_LINE = re.compile(r"Control peer address \[(.+)\]")
GAMEPAD_LINE = re.compile(r"Gamepad (\d+) will be ")
START_LINE = "Info: Sunshine version: "
LINE_TIME = re.compile(r"^\[(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)(\.\d+)?\]")


class PadLog:
    def __init__(self):
        self._inode = None
        self._offset = 0
        self._waiting = []
        self.firsts = {}
        self.indexes = []
        self.arrived = {}

    def follow(self, path: Path) -> None:
        try:
            with open(path, "rb") as handle:
                info = os.fstat(handle.fileno())
                if info.st_ino != self._inode or info.st_size < self._offset:
                    self._inode = info.st_ino
                    self._offset = 0
                    self._waiting = []
                    self.firsts = {}
                    self.indexes = []
                    self.arrived = {}
                handle.seek(self._offset)
                data = handle.read()
        except OSError:
            return
        end = data.rfind(b"\n") + 1
        self._offset += end
        for line in data[:end].decode("utf-8", errors="replace").splitlines():
            self._take(line)

    def _take(self, line: str) -> None:
        if START_LINE in line:
            self._waiting = []
            self.firsts = {}
            self.indexes = []
            self.arrived = {}
            return
        peer = PEER_LINE.search(line)
        if peer is not None:
            address = _bare(peer.group(1).rpartition(":")[0])
            if address not in self.firsts and address not in self._waiting:
                self._waiting.append(address)
            return
        pad = GAMEPAD_LINE.search(line)
        if pad is None or int(pad.group(1)) in self.indexes:
            return
        self.indexes.append(int(pad.group(1)))
        stamp = LINE_TIME.match(line)
        if stamp is not None:
            self.arrived[self.indexes[-1]] = time.mktime(time.strptime(stamp.group(1), "%Y-%m-%d %H:%M:%S")) \
                + float(stamp.group(2) or 0)
        if len(self._waiting) == 1:
            self.firsts[self._waiting[0]] = self.indexes[-1]
        self._waiting = []


class HostStreams:
    def __init__(self, *, sunshine, room_id: str, online: bool, meet, digest: bytes, ceiling, uhd, debug):
        self._sunshine = sunshine
        self._room_id = room_id
        self._online = online
        self._meet = meet
        self._digest = digest
        self._ceiling = ceiling
        self._uhd = uhd
        self._debug = debug
        self._seats = {}
        self._pairing = None
        self._closed = False
        self._stale = None
        self.host_size = None
        self.speed_mbit = 0.0
        self._measured_for = 0
        self._wanted = 0
        self.checking = False

    def seat_taken(self, index: int, ip: str, piped: bool) -> None:
        old = self._seats.pop(index, None)
        if old is not None and old["pipe"] is not None:
            old["pipe"].close()
        entry = {
            "pin": _fresh_pin(),
            "occ": secrets.token_hex(4),
            "n": secrets.token_hex(16),
            "ip": ip,
            "source": f"127.0.0.{index + 1}",
            "piped": piped and self._online,
            "paired": False,
            "confirmed": False,
            "since": time.monotonic(),
            "pipe": None,
            "path": "",
            "reported": "",
            "kb": 0,
            "consent": False,
        }
        self._seats[index] = entry
        if entry["piped"] and self._meet is not None:
            entry["opening"] = asyncio.ensure_future(self._open_pipe(index, entry))
        if self._pairing is None or self._pairing.done():
            self._pairing = asyncio.ensure_future(self._pair_loop())
            self._pairing.add_done_callback(_report_crash)

    async def _open_pipe(self, index: int, entry: dict) -> None:
        pipe = StreamPipe(role="host", meet=self._meet, room=self._room_id, seat=index,
                          token=stream_token(self._digest, "host"), mbit=STREAM_MBIT_DECLARED, occupant=entry["occ"],
                          allow_direct=not FORCE_RELAY[0],
                          source=entry["source"], on_path=lambda path: self._on_path(entry, path),
                          debug=self._debug)
        if not await pipe.start():
            decky.logger.warning("stream: couldn't open the pipe for seat %s", index)
            return
        if self._closed or self._seats.get(index) is not entry:
            pipe.close()
            return
        entry["pipe"] = pipe

    def _on_path(self, entry: dict, path: str) -> None:
        entry["path"] = path
        self._debug("stream: host pipe path %s", path)

    def seat_gone(self, index: int) -> None:
        entry = self._seats.pop(index, None)
        if entry is None:
            return
        if entry["pipe"] is not None:
            entry["pipe"].close()
        if entry["paired"]:
            asyncio.ensure_future(asyncio.to_thread(self._sunshine.unpair_name, _client_name(entry))) \
                .add_done_callback(_report_crash)

    def report(self, index: int, state: str, kb: int = 0, consent: bool = False) -> None:
        entry = self._seats.get(index)
        if entry is None:
            return
        entry["kb"] = kb
        entry["consent"] = consent
        if entry["paired"] and state in ("", "connecting", "streaming", "relay"):
            entry["confirmed"] = True
        lost = state == "pairing" and entry["paired"] and entry["confirmed"]
        if (state == "failed" and entry["paired"] and entry["reported"] != "failed") or lost:
            self._rearm(entry)
        entry["reported"] = state

    def _rearm(self, entry: dict) -> None:
        entry["pin"] = _fresh_pin(entry["pin"])
        entry["paired"] = False
        entry["confirmed"] = False
        if self._pairing is None or self._pairing.done():
            self._pairing = asyncio.ensure_future(self._pair_loop())
            self._pairing.add_done_callback(_report_crash)

    def forget_pairings(self) -> None:
        for entry in self._seats.values():
            self._rearm(entry)

    def streaming(self) -> bool:
        return any(entry["reported"] in ("connecting", "streaming", "relay") or not entry["paired"]
                   for entry in self._seats.values())

    def address(self, index: int) -> str:
        entry = self._seats.get(index)
        if entry is None:
            return ""
        return entry["source"] if entry["piped"] else entry["ip"]

    def seat_state(self, index: int) -> str:
        entry = self._seats.get(index)
        if entry is None:
            return ""
        if entry["reported"] == "failed" or entry["paired"]:
            return entry["reported"]
        if entry["pipe"] is not None and entry["pipe"].unanswered:
            return "failed"
        return "pairing"

    def body(self, index: int, key: bytes) -> dict:
        entry = self._seats.get(index)
        if entry is None:
            return {"pin": "", "token": "", "n": secrets.token_hex(16), "cap": 0, "full": False, "occ": "",
                    "low": False, "max": 0, "uhd": False}
        label = f"{index}|{entry['occ']}"
        low = not entry["piped"] and self._lan_order(index) > LAN_FULL_GUESTS
        token = proto.wrap(key, "stoken", entry["n"], bytes.fromhex(stream_token(self._digest, label))) \
            if entry["piped"] else ""
        body = {
            "pin": proto.wrap_pin(key, entry["n"], entry["pin"]) if not entry["paired"] else "",
            "token": token,
            "n": entry["n"],
            **self._share(index),
            "occ": entry["occ"],
            "low": low,
            "max": self._ceiling(),
            "uhd": bool(self._uhd()) and entry["consent"] and (not entry["piped"] or entry["path"] == "direct"),
        }
        if self.host_size is not None:
            body["hs"] = list(self.host_size)
        return body

    def budget_kbps(self) -> int:
        return int(self.speed_mbit * 1000 * SPEED_SHARE) if self.speed_mbit > 0 else 0

    def _share(self, index: int) -> dict:
        budget = self.budget_kbps()
        entry = self._seats[index]
        if not entry["piped"] or budget <= 0:
            return {"cap": 0, "full": False}
        used = 0
        first = True
        for seat, other in self._seats.items():
            if seat == index or not other["piped"]:
                continue
            if seat < index:
                first = False
            if other["kb"]:
                used += other["kb"]
            elif seat < index:
                used += FLOOR_KBPS
        remaining = budget - used
        full = remaining < FLOOR_KBPS and not first and not entry["kb"]
        return {"cap": min(CEILING_KBPS, max(500, remaining)), "full": full}

    def _lan_order(self, index: int) -> int:
        return sum(1 for seat, entry in self._seats.items() if seat <= index and not entry["piped"])

    async def _pair_loop(self) -> None:
        said = {}
        while not self._closed:
            waiting = [entry for entry in self._seats.values() if not entry["paired"]]
            if not waiting:
                return
            for index, entry in list(self._seats.items()):
                opening = entry.get("opening")
                if entry["piped"] and entry["pipe"] is None and self._meet is not None \
                        and (opening is None or opening.done()):
                    entry["opening"] = asyncio.ensure_future(self._open_pipe(index, entry))
            try:
                pending = await asyncio.to_thread(self._sunshine.pending_pins)
            except Exception as e:
                failure = type(e).__name__
                if failure != said.get("read"):
                    decky.logger.warning("stream: can't read Sunshine's pairing requests (%s: %s)", failure, e)
                said["read"] = failure
                pending = []
            else:
                said.pop("read", None)
                if self._stale is None:
                    self._stale = {request["id"] for request in pending}
                    if self._stale:
                        self._debug("stream: leaving %s pairing request(s) from before this window alone",
                                    len(self._stale))
                pending = [request for request in pending if request["id"] not in self._stale]
            if pending:
                self._debug("stream: pairing requests %s, seats waiting %s",
                            [(request["id"][:8], _bare(request["address"])) for request in pending],
                            [each["source"] if each["piped"] else each["ip"] for each in waiting])
                heard = sorted(_bare(request["address"]) for request in pending)
                expected = sorted(each["source"] if each["piped"] else each["ip"] for each in waiting)
                if not set(heard) & set(expected) and (heard, expected) != said.get("match"):
                    decky.logger.info("stream: Sunshine has pairing requests from %s, the seats waiting are %s",
                                      heard, expected)
                said["match"] = (heard, expected)
            for request in pending:
                address = _bare(request["address"])
                entry = next((each for each in waiting
                              if address == (each["source"] if each["piped"] else each["ip"])), None)
                if entry is None or entry["paired"]:
                    continue
                self._debug("stream: answering pairing request %s from %s", request["id"][:8], address)
                asked = time.monotonic()
                try:
                    ok = await asyncio.to_thread(self._sunshine.answer_pin, request["id"], entry["pin"],
                                                 _client_name(entry))
                except Exception as e:
                    self._debug("stream: answering a pairing request failed (%s)", type(e).__name__)
                    ok = False
                if ok:
                    entry["paired"] = True
                    decky.logger.info("stream: paired a guest from %s", "the pipe" if entry["piped"] else address)
                else:
                    decky.logger.error("stream: Sunshine refused the PIN for a guest from %s after %.1fs (PIN mark %s)",
                                       "the pipe" if entry["piped"] else address, time.monotonic() - asked,
                                       _pin_mark(entry["n"], entry["pin"]))
                    self._stale = None
                    break
            await asyncio.sleep(PAIR_POLL_SECONDS)

    async def measure(self, server, kbps: int = SPEED_CHECK_KBPS) -> None:
        self._wanted = max(self._wanted, kbps)
        if server is None or self.checking:
            return
        while self._wanted > self._measured_for and not self._closed:
            await self._measure_once(server, self._wanted)

    async def _measure_once(self, server, kbps: int) -> None:
        self._measured_for = kbps
        size = int(kbps * 1000 / 8 * SPEED_SECONDS * 4) // SPEED_CONNECTIONS
        self.checking = True
        try:
            results = await asyncio.wait_for(asyncio.gather(
                *(_speed_check(server, size) for _ in range(SPEED_CONNECTIONS)), return_exceptions=True),
                SPEED_TIMEOUT)
        except Exception as e:
            self._debug("stream: the upload check failed (%s)", type(e).__name__)
            return
        finally:
            self.checking = False
        mbit = sum(result for result in results if isinstance(result, float))
        if mbit <= 0:
            self._debug("stream: the upload check got no answer")
            return
        self.speed_mbit = mbit
        decky.logger.info("stream: upload %.1f Mbit/s, %s kbps for guests online", mbit, self.budget_kbps())

    def close(self) -> None:
        self._closed = True
        if self._pairing is not None:
            self._pairing.cancel()
        for entry in self._seats.values():
            if entry["pipe"] is not None:
                entry["pipe"].close()
        self._seats.clear()


def _pin_mark(nonce: str, pin: str) -> str:
    return hmac.new(nonce.encode("ascii"), f"pin|{pin}".encode("ascii"), hashlib.sha256).hexdigest()[:8]


def _fresh_pin(old: str = "") -> str:
    while True:
        pin = f"{secrets.randbelow(10000):04d}"
        if pin != old:
            return pin


def _client_name(entry: dict) -> str:
    return f"cheevodeck-{entry['source'].rsplit('.', 1)[1]}"


def _report_crash(task) -> None:
    if not task.cancelled() and task.exception() is not None:
        decky.logger.warning("stream: a background task failed (%r)", task.exception())


async def _speed_check(server, size: int) -> float:
    reader, writer = await lobby_client.connect(server)
    try:
        writer.write(lobby_client.envelope({"op": "speed", "v": proto.VERSION, "bytes": size}))
        await writer.drain()
        first = await lobby_client.read_envelope(reader)
        if not isinstance(first, dict) or first.get("op") != "go":
            return 0.0
        filler = bytes(SPEED_CHUNK)
        sent = 0
        answer = asyncio.ensure_future(lobby_client.read_envelope(reader))
        try:
            while sent < size and not answer.done():
                writer.write(filler)
                await writer.drain()
                sent += len(filler)
        except OSError:
            pass
        try:
            result = await asyncio.wait_for(answer, SPEED_SECONDS * 2)
        finally:
            if not answer.done():
                answer.cancel()
        mbit = result.get("mbit") if isinstance(result, dict) and result.get("op") == "speed" else 0
        return float(mbit) if type(mbit) in (int, float) and mbit > 0 else 0.0
    finally:
        writer.close()


class GuestStream:
    def __init__(self, *, user_home: Path, config: Path, room_id: str, seat: int, online: bool, meet, host_ip: str,
                 debug):
        self._user_home = Path(user_home)
        self._config = Path(config)
        self._room_id = room_id
        self._seat = seat
        self._online = online
        self._meet = meet
        self._host_ip = host_ip
        self._debug = debug
        self.address = "127.0.0.1" if online else host_ip
        self.paired = False
        self.failed = False
        self.full = False
        self.cap = 0
        self.low = False
        self.max = 0
        self.uhd = False
        self.host_size = None
        self.kbps = 0
        self._pin = ""
        self._pin_nonce = ""
        self._pipe = None
        self._pipe_task = None
        self._pipe_failed_at = 0.0
        self.ports_taken = False
        self._pairing = None
        self._tried_at = 0.0
        self._closed = False

    @property
    def path(self) -> str:
        if not self._online:
            return "direct"
        return self._pipe.path if self._pipe is not None else "punching"

    def take(self, stream, key: bytes, idle: bool = True) -> None:
        if stream is None or self._closed:
            return
        self.cap = stream["cap"]
        self.full = stream["full"]
        self.low = stream["low"]
        self.max = stream["max"]
        self.uhd = stream["uhd"]
        self.host_size = stream["hs"]
        if self._online and self._pipe is None and self._pipe_task is None and stream["token"] and self._meet \
                and time.monotonic() - self._pipe_failed_at >= PIPE_RETRY_SECONDS:
            raw = proto.unwrap(key, "stoken", stream["n"], stream["token"])
            if raw is not None and stream["occ"]:
                self._pipe_task = asyncio.ensure_future(self._open_pipe(raw.hex(), stream["occ"]))
                self._pipe_task.add_done_callback(_report_crash)
        if not stream["pin"]:
            return
        pin = proto.unwrap_pin(key, stream["n"], stream["pin"])
        if pin is None:
            return
        if self.paired:
            if pin == self._pin or not idle:
                return
            self.paired = False
            self.failed = False
        busy = self._pairing is not None and not self._pairing.done()
        if busy or (self.failed and time.monotonic() - self._tried_at < GUEST_PAIR_RETRY_SECONDS):
            return
        if self._online and (self._pipe is None or self._pipe.path in ("punching", "busy")):
            return
        self._pin = pin
        self._pin_nonce = stream["n"]
        self._tried_at = time.monotonic()
        self._pairing = asyncio.ensure_future(asyncio.to_thread(self._pair))

    async def _open_pipe(self, token: str, occupant: str) -> None:
        pipe = StreamPipe(role="guest", meet=self._meet, room=self._room_id, seat=self._seat, token=token,
                          mbit=STREAM_MBIT_DECLARED, occupant=occupant, debug=self._debug, allow_direct=not FORCE_RELAY[0])
        if not await pipe.start():
            if not self.ports_taken:
                decky.logger.warning("stream: couldn't open the guest pipe, Moonlight's ports are taken here")
            self.failed = True
            self.ports_taken = True
            self._pipe_failed_at = time.monotonic()
            self._pipe_task = None
            return
        if self._closed:
            pipe.close()
            return
        if self.ports_taken:
            self.ports_taken = False
            self.failed = False
        self._pipe = pipe

    def forget_pairing(self) -> None:
        self.paired = False
        self.failed = False
        self._pin = ""

    def unpaired_after_all(self) -> bool:
        try:
            code, out, err = subprocess_util.run_command(
                self._moonlight(f"list {shlex.quote(self.address)}"), timeout=LIST_SECONDS, env=self._env(),
                as_data_owner=True)
        except Exception as e:
            self._debug("stream: couldn't check the pairing before the launch (%s)", type(e).__name__)
            return False
        return code != 0 and NOT_PAIRED in f"{out}{err}"

    def wait_paired(self, seconds: float) -> None:
        deadline = time.monotonic() + seconds
        while not self.paired and not self._closed and time.monotonic() < deadline:
            time.sleep(0.5)

    def host_busy(self) -> bool:
        try:
            with urllib.request.urlopen(f"http://{self.address}:{SERVERINFO_PORT}/serverinfo",
                                        timeout=SERVERINFO_SECONDS) as reply:
                text = reply.read(SERVERINFO_MAX).decode("utf-8", errors="replace")
        except (OSError, ValueError):
            return False
        return "SUNSHINE_SERVER_BUSY" in text

    def wait_turn(self, ahead: int) -> None:
        if ahead <= 0:
            return
        self._debug("stream: %s guest(s) ahead, waiting for the host's stream to start", ahead)
        deadline = time.monotonic() + ahead * TURN_SECONDS
        while not self._closed and time.monotonic() < deadline:
            if self.host_busy():
                return
            time.sleep(TURN_POLL_SECONDS)
        if not self._closed:
            decky.logger.info("stream: the host's stream never started, launching anyway")

    @property
    def busy(self) -> bool:
        return self._online and self._pipe is not None and self._pipe.path == "busy"

    def state(self, launched: bool, seen: bool) -> str:
        if self.failed and not self.paired:
            return "failed"
        if self._online and self._pipe is not None and (self._pipe.path == "busy" or self._pipe.unanswered):
            return "failed"
        if not self.paired:
            return "pairing"
        if not launched:
            return ""
        if not seen:
            return "connecting"
        return "relay" if self.path == "relay" else "streaming"

    def _env(self) -> dict:
        owner = child_owner()
        uid = owner[0] if owner else os.getuid()
        return {
            "HOME": str(self._user_home),
            "PATH": "/usr/bin:/bin:/usr/local/bin",
            "XDG_RUNTIME_DIR": f"/run/user/{uid}",
            "XDG_DATA_HOME": str(self._user_home / ".local" / "share"),
            "DBUS_SESSION_BUS_ADDRESS": f"unix:path=/run/user/{uid}/bus",
        }

    def _moonlight(self, inner: str) -> list:
        return ["flatpak", "run", "--user", "--env=QT_QPA_PLATFORM=offscreen", "--command=sh", MOONLIGHT_APP, "-c",
                f"export XDG_CONFIG_HOME={shlex.quote(str(self._config))}; exec moonlight {inner}"]

    def _owner_ids(self):
        owner = child_owner()
        return (owner[0], owner[1]) if owner else (None, None)

    def _pair(self) -> None:
        try:
            for argv in (["rm", "-rf", "--", str(self._config)], ["mkdir", "-p", "--", str(self._config)]):
                code, _out, err = subprocess_util.run_command(argv, timeout=LIST_SECONDS, env=self._env(),
                                                              as_data_owner=True)
                if code != 0:
                    raise OSError(err.strip()[:200])
        except Exception as e:
            decky.logger.warning("stream: couldn't make Moonlight's folder (%s)", type(e).__name__)
            self.failed = True
            return
        uid, gid = self._owner_ids()
        output = tempfile.TemporaryFile()
        try:
            proc = subprocess.Popen(self._moonlight(f"pair {shlex.quote(self.address)} --pin {self._pin}"),
                                    env=self._env(), stdout=output, stderr=subprocess.STDOUT,
                                    user=uid, group=gid, extra_groups=[] if uid is not None else None)
        except OSError as e:
            output.close()
            decky.logger.warning("stream: couldn't run Moonlight to pair (%s)", e)
            self.failed = True
            return
        started = time.monotonic()
        deadline = started + PAIR_GIVE_UP_SECONDS
        paired = False
        listed = ""
        try:
            while time.monotonic() < deadline and not self._closed:
                time.sleep(1.5)
                ended = proc.poll() is not None
                try:
                    code, out, err = subprocess_util.run_command(
                        self._moonlight(f"list {shlex.quote(self.address)}"), timeout=LIST_SECONDS, env=self._env(),
                        as_data_owner=True)
                    listed = (err or out).strip()
                except Exception as e:
                    code = 1
                    listed = type(e).__name__
                if code == 0:
                    paired = True
                    break
                if ended:
                    break
        finally:
            exit_code = proc.poll()
            self.kill_moonlight()
            try:
                proc.wait(timeout=KILL_SECONDS)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
        self.paired = paired
        self.failed = not paired
        if paired:
            output.close()
            decky.logger.info("stream: paired with the host in %.1fs", time.monotonic() - started)
            return
        try:
            output.seek(0)
            said = output.read()[-2000:].decode("utf-8", errors="replace")
        except OSError:
            said = ""
        finally:
            output.close()
        lines = [line.strip() for line in said.splitlines() if line.strip()]
        decky.logger.error("stream: couldn't pair with the host at %s after %.1fs, PIN mark %s (pair %s; Moonlight: %s; "
                           "list: %s)", self.address, time.monotonic() - started, _pin_mark(self._pin_nonce, self._pin),
                           f"exited {exit_code}" if exit_code is not None else "still waiting",
                           " | ".join(lines[-3:]) or "nothing", listed.splitlines()[-1][:200] if listed else "nothing")

    def kill_moonlight(self) -> None:
        end_moonlight(self._config)

    def _picture(self, width: int, height: int, top: int):
        width, height = stream_size(width, height, top)
        if self.host_size is not None and self.host_size[1] < height:
            width, height = stream_size(*self.host_size, top)
            self._debug("stream: capped at the host's %sx%s", width, height)
        return width, height

    def launch_options(self, width: int, height: int, slow: bool, watch: bool, overlay: bool = False,
                       vsync: bool = True, frame_pacing: bool = False) -> str:
        screen = (width, height)
        top = uhd_top(height, self.host_size) if self.uhd else STREAM_HEIGHT_MAX
        width, height = self._picture(*screen, top)
        relayed = self.path != "direct" or (self.low and not self.uhd)
        kbps = tier_kbps(height, relayed)
        if self.max and not relayed:
            kbps = self.max if self.uhd else min(self.max, tier_kbps(STREAM_HEIGHT_MAX, False))
        elif self.max:
            kbps = min(kbps, self.max)
        if slow:
            kbps //= 2
        if self.cap:
            kbps = min(kbps, self.cap)
        if height > STREAM_HEIGHT_MAX and kbps < UHD_MIN_KBPS.get(height, 0):
            top = next((step for step in UHD_STEPS if step <= height and kbps >= UHD_MIN_KBPS.get(step, 0)),
                       STREAM_HEIGHT_MAX)
            width, height = self._picture(*screen, top)
            kbps = min(kbps, tier_kbps(height, relayed))
            self._debug("stream: %s kbps is too little above 1080p, %sx%s instead", kbps, width, height)
        self.kbps = kbps
        parts = ["stream", self.address, "Game", "--resolution", f"{width}x{height}", "--fps", "60",
                 "--bitrate", str(kbps), "--video-codec", "H.264", "--display-mode", "fullscreen",
                 "--no-quit-after", "--audio-on-host"]
        if self._online:
            parts += ["--packet-size", str(ONLINE_PACKET_SIZE)]
        if overlay:
            parts.append("--performance-overlay")
        if not vsync:
            parts.append("--no-vsync")
        if frame_pacing:
            parts.append("--frame-pacing")
        inner = f"export XDG_CONFIG_HOME={shlex.quote(str(self._config))}; "
        if watch:
            inner += ("export SDL_GAMECONTROLLER_ALLOW_STEAM_VIRTUAL_GAMEPAD=0 "
                      "SDL_GAMECONTROLLER_IGNORE_DEVICES_EXCEPT=0x0000/0x0000; ")
        inner += "exec moonlight " + " ".join(shlex.quote(part) for part in parts)
        decky.logger.info("stream: launching Moonlight at %sx%s, %s kbps%s%s%s", width, height, kbps,
                          ", relayed" if self.path == "relay" else "", "" if vsync else ", V-Sync off",
                          ", frame pacing" if frame_pacing else "")
        return f"run --user --command=sh {MOONLIGHT_APP} -c {shlex.quote(inner)}"

    def close(self) -> None:
        self._closed = True
        if self._pipe is not None:
            self._pipe.close()
            self._pipe = None
