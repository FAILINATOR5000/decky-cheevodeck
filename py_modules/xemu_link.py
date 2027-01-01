import heapq
import json
import os
import secrets
import select
import socket
import struct
import sys
import time

GAPS = (0.02, 0.06)
HEAD = struct.Struct("!8sIIB")
SECOND, SPLIT, ONCE = 1, 2, 4
LINE_RATE = 500_000
PIECE = 1200
FRAME_MIN, FRAME_MAX = 14, 1600
KEEP = 1024
HELLO_SECONDS = 2
QUIET_SECONDS = 15
START_SECONDS = 180
LOOK_SECONDS = 5


class Arrivals:
    def __init__(self, run):
        self.run = run
        self.top = 0
        self.seen = set()
        self.halves = {}

    def take(self, number, flags, piece):
        at = (number, flags & SECOND)
        if at in self.seen or number < self.top - KEEP:
            return None
        self.top = max(self.top, number)
        self.seen.add(at)
        if len(self.seen) > 4 * KEEP:
            oldest = self.top - KEEP
            self.seen = {old for old in self.seen if old[0] >= oldest}
            self.halves = {old: half for old, half in self.halves.items() if old >= oldest}
        if not flags & SPLIT:
            return piece
        other = self.halves.pop(number, None)
        if other is None:
            self.halves[number] = piece
            return None
        return other + piece if flags & SECOND else piece + other


class Peer:
    def __init__(self, tag, address=None, once=False):
        self.tag = tag
        self.address = address
        self.once = once
        self.sent = 0
        self.heard = 0.0
        self.arrivals = None
        self.spare = LINE_RATE
        self.counted = 0.0

    def left(self, now):
        self.spare = min(LINE_RATE, self.spare + (now - self.counted) * LINE_RATE)
        self.counted = now
        return self.spare

    def count(self, size, now):
        self.spare = max(-LINE_RATE, self.left(now) - size)


class Link:
    def __init__(self, near, far, peers, guest):
        self.near = near
        self.far = far
        self.peers = {peer.tag: peer for peer in peers}
        self.guest = guest
        self.run = secrets.randbits(32)
        self.xemu = None
        self.copies = []
        self.order = 0
        self.hello_at = 0.0

    def send(self, peer, frame, now):
        peer.sent += 1
        pieces = [(0, frame)]
        if len(frame) > PIECE:
            pieces = [(SPLIT, frame[:PIECE]), (SPLIT | SECOND, frame[PIECE:])]
        for flags, piece in pieces:
            if peer.once:
                flags |= ONCE
            data = HEAD.pack(peer.tag, self.run, peer.sent, flags) + piece
            _send(self.far, data, peer.address)
            peer.count(len(data), now)
            if not frame or peer.once:
                continue
            for gap in GAPS:
                if peer.left(now) >= len(data):
                    peer.count(len(data), now)
                    self.order += 1
                    heapq.heappush(self.copies, (now + gap, self.order, data, peer.address))

    def spread(self, frame, sender, now):
        for peer in self.peers.values():
            if peer is sender or peer.address is None:
                continue
            if self.guest or now - peer.heard < QUIET_SECONDS:
                self.send(peer, frame, now)

    def from_near(self, frame, address, now):
        self.xemu = address
        self.spread(frame, None, now)

    def from_far(self, data, address, now):
        if len(data) < HEAD.size:
            return
        tag, run, number, flags = HEAD.unpack_from(data)
        peer = self.peers.get(tag)
        if peer is None:
            return
        if peer.arrivals is None or peer.arrivals.run != run:
            peer.arrivals = Arrivals(run)
        peer.heard = now
        peer.count(len(data), now)
        if not self.guest:
            peer.address = address
            peer.once = bool(flags & ONCE)
        if len(data) == HEAD.size:
            return
        frame = peer.arrivals.take(number, flags, data[HEAD.size:])
        if frame is None or not FRAME_MIN <= len(frame) <= FRAME_MAX:
            return
        if self.xemu is not None:
            _send(self.near, frame, self.xemu)
        if not self.guest:
            self.spread(frame, peer, now)

    def send_copies(self, now):
        while self.copies and self.copies[0][0] <= now:
            _at, _order, data, address = heapq.heappop(self.copies)
            _send(self.far, data, address)

    def turn(self):
        now = time.monotonic()
        wait = min(1.0, max(0.0, self.copies[0][0] - now)) if self.copies else 1.0
        ready = select.select((self.near, self.far), (), (), wait)[0]
        now = time.monotonic()
        for sock, take in ((self.near, self.from_near), (self.far, self.from_far)):
            if sock not in ready:
                continue
            for _ in range(64):
                try:
                    data, address = sock.recvfrom(4096)
                except OSError:
                    break
                take(data, address, now)
        self.send_copies(now)
        if self.guest and now >= self.hello_at:
            self.hello_at = now + HELLO_SECONDS
            for peer in self.peers.values():
                self.send(peer, b"", now)


def _send(sock, data, address):
    try:
        sock.sendto(data, address)
    except OSError:
        pass


def _socket(host, port):
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 1024 * 1024)
    sock.setblocking(False)
    sock.bind((host, port))
    return sock


def _names(pid, folder):
    try:
        with open(f"/proc/{pid}/cmdline", "rb") as handle:
            return folder in handle.read()
    except OSError:
        return False


def _user_of(folder, last):
    if last and _names(last, folder):
        return last
    own = os.getpid()
    for name in os.listdir("/proc"):
        if name.isdigit() and int(name) != own and _names(name, folder):
            return int(name)
    return 0


def main():
    ask = json.loads(sys.stdin.readline())
    near = _socket("127.0.0.1", 0)
    far = _socket("0.0.0.0", ask["listen"])
    if ask["listen"]:
        peers = [Peer(bytes.fromhex(tag)) for tag in ask["tags"]]
    else:
        peers = [Peer(bytes.fromhex(ask["tag"]), tuple(ask["to"]), ask["once"])]
    link = Link(near, far, peers, not ask["listen"])
    print(near.getsockname()[1], flush=True)
    sys.stdout.close()
    folder = os.fsencode(ask["folder"])
    started = time.monotonic()
    look_at = 0.0
    game, came = 0, False
    while True:
        link.turn()
        now = time.monotonic()
        if now < look_at:
            continue
        look_at = now + LOOK_SECONDS
        game = _user_of(folder, game)
        came = came or bool(game)
        if not game and (came or now - started > START_SECONDS):
            return


if __name__ == "__main__":
    main()
