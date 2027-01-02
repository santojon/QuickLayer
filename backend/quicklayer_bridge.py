"""The compiled backend beside the plugin: one JSON request a line on its standard input, each
reply matched by id. A call starts it again after it ends, a few times a minute at most."""

import asyncio
import itertools
import json
import platform
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

PROGRAM = "quicklayer-backend"
EXIT_SECONDS = 5
# A reply carries a whole play history's text; asyncio's own limit for a line is 64 KiB.
LINE_LIMIT = 256 * 1024 * 1024
MOST_STARTS = 4
STARTS_SECONDS = 60


class Gone(Exception):
    """The program did not answer."""


def program_path(
    plugin: Path, system: str = sys.platform, machine: str = platform.machine()
) -> Path | None:
    is_x86_64 = machine.lower() in ("x86_64", "amd64")
    if system == "darwin":
        return plugin / "bin" / "macos-universal" / PROGRAM
    if system == "linux" and is_x86_64:
        return plugin / "bin" / "linux-x86_64" / PROGRAM
    if system == "win32" and is_x86_64:
        return plugin / "bin" / "windows-x86_64" / f"{PROGRAM}.exe"
    return None


class Run:
    """One run of the program, and the calls it has not answered yet."""

    def __init__(self, process: asyncio.subprocess.Process) -> None:
        self.process = process
        self.asked: dict[int, asyncio.Future] = {}
        self.ids = itertools.count(1)
        self.listening = asyncio.create_task(self.listen())

    def has_ended(self) -> bool:
        return self.listening.done()

    async def listen(self) -> None:
        try:
            while line := await self.process.stdout.readline():
                self.answer(line)
        except ValueError:
            self.process.kill()
        finally:
            for answer in self.asked.values():
                if not answer.done():
                    answer.set_exception(Gone("the backend stopped before it answered"))
            self.asked.clear()

    def answer(self, line: bytes) -> None:
        try:
            reply = json.loads(line)
        except ValueError:
            return
        answer = self.asked.pop(reply.get("id"), None) if isinstance(reply, dict) else None
        if answer is not None and not answer.done():
            answer.set_result(reply)

    async def call(self, method: str, args: dict[str, Any]) -> Any:
        number = next(self.ids)
        answer = self.asked[number] = asyncio.get_running_loop().create_future()
        request = json.dumps({"id": number, "method": method, "args": args}) + "\n"
        try:
            self.process.stdin.write(request.encode())
            await self.process.stdin.drain()
        except (ConnectionError, RuntimeError):
            self.asked.pop(number, None)
            raise Gone("the backend stopped before it was asked") from None
        reply = await answer
        if not reply.get("ok"):
            raise RuntimeError(reply.get("error") or "the backend refused the call")
        return reply.get("result")

    async def stop(self) -> None:
        self.process.stdin.close()
        try:
            await asyncio.wait_for(self.process.wait(), EXIT_SECONDS)
        except TimeoutError:
            self.process.kill()
            await self.process.wait()
        await self.listening


class Bridge:
    def __init__(self) -> None:
        self.path: Path | None = None
        self.env: dict[str, str] = {}
        self.run: Run | None = None
        self.starts: list[float] = []
        self.has_stopped = False
        self.starting = asyncio.Lock()

    def status(self) -> str:
        if self.path is None or not self.path.is_file():
            return "missing"
        return "running" if self.run and not self.run.has_ended() else "stopped"

    async def start(self, path: Path | None, env: dict[str, str]) -> bool:
        self.path, self.env = path, env
        try:
            await self.running()
        except Gone:
            return False
        return True

    async def start_again(self) -> str:
        self.starts.clear()
        await self.start(self.path, self.env)
        return self.status()

    async def call(self, method: str, args: dict[str, Any]) -> Any:
        return await (await self.running()).call(method, args)

    async def running(self) -> Run:
        async with self.starting:
            if self.has_stopped:
                raise Gone("the backend was stopped")
            if self.run is None or self.run.has_ended():
                self.run = await self.started()
            return self.run

    async def started(self) -> Run:
        if self.path is None or not self.path.is_file():
            raise Gone("the backend's program is missing")
        now = time.monotonic()
        self.starts = [at for at in self.starts if now - at < STARTS_SECONDS]
        if len(self.starts) >= MOST_STARTS:
            raise Gone("the backend keeps stopping")
        self.starts.append(now)
        try:
            process = await asyncio.create_subprocess_exec(
                str(self.path),
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                env=self.env,
                limit=LINE_LIMIT,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        except OSError as error:
            raise Gone(f"the backend does not start: {error}") from None
        return Run(process)

    async def stop(self) -> None:
        async with self.starting:
            self.has_stopped = True
            if self.run is not None:
                await self.run.stop()
