"""The compiled backend beside the plugin: started once, asked over its standard input, one JSON
request a line, its replies matched by id. Where it is missing, does not start or stops, every call
goes to the Python backend instead."""

import asyncio
import itertools
import json
import os
import platform
import sys
from pathlib import Path
from typing import Any

PROGRAM = "quicklayer-backend"
EXIT_SECONDS = 5
# A reply carries a whole play history's text; asyncio's own limit for a line is 64 KiB.
LINE_LIMIT = 256 * 1024 * 1024


class Gone(Exception):
    """The program is not there to answer: the call goes to Python."""


def platform_folder(system: str = sys.platform, machine: str = platform.machine()) -> str | None:
    if system == "linux" and machine.lower() in ("x86_64", "amd64"):
        return "linux-x86_64"
    return "macos-universal" if system == "darwin" else None


def program(plugin: Path) -> Path | None:
    """The plugin's program for this system, when it is there to run."""
    folder = platform_folder()
    path = plugin / "bin" / folder / PROGRAM if folder else None
    return path if path and os.access(path, os.X_OK) else None


class Bridge:
    def __init__(self) -> None:
        self.process: asyncio.subprocess.Process | None = None
        self.listening: asyncio.Task | None = None
        self.asked: dict[int, asyncio.Future] = {}
        self.ids = itertools.count(1)

    async def start(self, path: Path, env: dict[str, str]) -> bool:
        try:
            self.process = await asyncio.create_subprocess_exec(
                str(path),
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                env=env,
                limit=LINE_LIMIT,
            )
        except OSError:
            return False
        self.listening = asyncio.create_task(self.listen(self.process.stdout))
        return True

    async def listen(self, replies: asyncio.StreamReader) -> None:
        try:
            while line := await replies.readline():
                self.answered(line)
        except ValueError:
            pass
        finally:
            self.ended()

    def answered(self, line: bytes) -> None:
        try:
            reply = json.loads(line)
        except ValueError:
            return
        answer = self.asked.pop(reply.get("id"), None) if isinstance(reply, dict) else None
        if answer is not None and not answer.done():
            answer.set_result(reply)

    def ended(self) -> None:
        """Every call still unanswered goes to Python, and so does every call from now on."""
        self.process = None
        for answer in self.asked.values():
            if not answer.done():
                answer.set_exception(Gone())
        self.asked.clear()

    async def sent(self, line: bytes) -> None:
        if self.process is None or self.process.stdin is None:
            raise Gone()
        try:
            self.process.stdin.write(line)
            await self.process.stdin.drain()
        except (ConnectionError, RuntimeError):
            raise Gone() from None

    async def call(self, method: str, args: dict[str, Any]) -> Any:
        """The program's answer; its error raised as Python's own would be."""
        if self.process is None:
            raise Gone()
        number = next(self.ids)
        answer = self.asked[number] = asyncio.get_running_loop().create_future()
        request = json.dumps({"id": number, "method": method, "args": args}) + "\n"
        try:
            await self.sent(request.encode())
        except Gone:
            self.asked.pop(number, None)
            raise
        reply = await answer
        if not reply.get("ok"):
            raise RuntimeError(reply.get("error") or "the backend refused the call")
        return reply.get("result")

    async def stop(self) -> None:
        """Ends the program's input, as the standard's backends stop on, and waits for it; one
        that does not stop in time is killed."""
        process = self.process
        if process is None:
            return
        process.stdin.close()
        try:
            await asyncio.wait_for(process.wait(), EXIT_SECONDS)
        except TimeoutError:
            process.kill()
            await process.wait()
        if self.listening is not None:
            await self.listening
