"""One reading of play history: why it is refused, when it ends, and the turn it takes."""

import asyncio
import errno
import threading
import time
from collections.abc import Callable
from typing import Any, BinaryIO

# Inside the 30 seconds the panel waits for an answer.
READ_SECONDS = 25
CHUNK = 1024 * 1024
# What the system says that the user can do something about; any other refusal is `unreadable`.
SYSTEM_REASONS = {
    errno.ENOENT: "missing",
    errno.ENOSPC: "no-room",
    errno.EDQUOT: "no-room",
}
# What a request that is not one of the frontend's raises: a part missing, or of another kind.
MALFORMED = (LookupError, TypeError, ValueError, AttributeError, RuntimeError)


class Refused(Exception):
    """Why a reading gives nothing, as a fixed code: no name, path or text of the file."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


class Reading:
    """The end of one reading: when it is stopped, or when its time is up."""

    def __init__(self, seconds: float = READ_SECONDS) -> None:
        self.stopped = threading.Event()
        self.ends = time.monotonic() + seconds

    def over(self) -> bool:
        return self.stopped.is_set() or time.monotonic() > self.ends

    def check(self) -> None:
        if self.over():
            raise Refused("stopped" if self.stopped.is_set() else "timed-out")

    def pour(self, source: BinaryIO, target: BinaryIO, limit: int) -> None:
        """Copies a file that holds up to `limit` bytes, however many it says it holds."""
        left = limit
        while chunk := source.read(CHUNK):
            self.check()
            left -= len(chunk)
            if left < 0:
                raise Refused("too-large")
            target.write(chunk)


def refusal(reason: str) -> dict[str, Any]:
    return {"ok": False, "reason": reason}


def answer(read: Callable[[Reading], str], reading: Reading) -> dict[str, Any]:
    """The text read, or why there is none."""
    try:
        return {"ok": True, "text": read(reading)}
    except Refused as refused:
        return refusal(refused.reason)
    except OSError as error:
        return refusal(SYSTEM_REASONS.get(error.errno, "unreadable"))
    except MALFORMED:
        return refusal("bad-request")


class Turn:
    """Readings one at a time, each off the event loop."""

    def __init__(self) -> None:
        self.reading: Reading | None = None

    async def take(self, read: Callable[[Reading], str]) -> dict[str, Any]:
        if self.reading:
            return refusal("busy")
        self.reading = reading = Reading()
        try:
            return await asyncio.to_thread(answer, read, reading)
        finally:
            # A call given up on leaves the thread behind: this ends it.
            reading.stopped.set()
            self.reading = None

    def stop(self) -> None:
        if self.reading:
            self.reading.stopped.set()
