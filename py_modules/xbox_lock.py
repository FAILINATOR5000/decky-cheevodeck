import fcntl
import os
import struct

FIRST, COUNT = 100, 110
OWNS, FORBIDS = (100, 5), (200, 5)
_FLOCK = "hhqqi4x"


def in_use(fd):
    ask = struct.pack(_FLOCK, fcntl.F_WRLCK, os.SEEK_SET, FIRST, COUNT, 0)
    try:
        answer = fcntl.fcntl(fd, fcntl.F_OFD_GETLK, ask)
    except OSError:
        return None
    return struct.unpack(_FLOCK, answer)[0] != fcntl.F_UNLCK


def hold(fd):
    for at, count in (OWNS, FORBIDS):
        fcntl.fcntl(fd, fcntl.F_OFD_SETLK, struct.pack(_FLOCK, fcntl.F_RDLCK, os.SEEK_SET, at, count, 0))
