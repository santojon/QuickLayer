import asyncio
import json
import os
import sys
import tempfile
import unittest
import unittest.mock
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

import quicklayer_bridge as bridge  # noqa: E402

# A stand-in for the program: answers `echo` with its arguments, the slow one after the next,
# refuses `bad`, ends on `end` and, as `stubborn`, outlives the end of its input.
STAND_IN = """
import json, sys, time
held = []
for line in sys.stdin:
    asked = json.loads(line)
    method, reply = asked["method"], {"id": asked["id"], "ok": True, "result": asked["args"]}
    if method == "end":
        sys.exit(1)
    if method == "bad":
        reply = {"id": asked["id"], "ok": False, "error": "refused"}
    if method == "slow":
        held.append(reply)
        continue
    print(json.dumps(reply), flush=True)
    for kept in held:
        print(json.dumps(kept), flush=True)
    held.clear()
if "stubborn" in sys.argv:
    time.sleep(60)
"""


def stand_in(folder: str, *flags: str) -> Path:
    path = Path(folder, "program")
    path.write_text(f"#!{sys.executable}\nimport sys\nsys.argv += {list(flags)!r}\n{STAND_IN}")
    path.chmod(0o755)
    return path


class BridgeTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.bridge = bridge.Bridge()

    async def asyncTearDown(self):
        await self.bridge.stop()
        self.folder.cleanup()

    async def started(self, *flags: str) -> None:
        program = stand_in(self.folder.name, *flags)
        self.assertTrue(await self.bridge.start(program, dict(os.environ)))

    async def test_matches_each_reply_to_its_call(self):
        await self.started()
        slow = asyncio.create_task(self.bridge.call("slow", {"n": 1}))
        await asyncio.sleep(0.05)
        fast = await self.bridge.call("echo", {"n": 2})
        self.assertEqual((fast, await slow), ({"n": 2}, {"n": 1}))

    async def test_raises_what_the_program_refuses(self):
        await self.started()
        with self.assertRaisesRegex(RuntimeError, "refused"):
            await self.bridge.call("bad", {})

    async def test_hands_every_call_to_python_once_the_program_ends(self):
        await self.started()
        slow = asyncio.create_task(self.bridge.call("slow", {}))
        await asyncio.sleep(0.05)
        with self.assertRaises(bridge.Gone):
            await self.bridge.call("end", {})
        with self.assertRaises(bridge.Gone):
            await slow
        with self.assertRaises(bridge.Gone):
            await self.bridge.call("echo", {})

    async def test_hands_every_call_to_python_without_a_program(self):
        self.assertFalse(await self.bridge.start(Path(self.folder.name, "none"), {}))
        with self.assertRaises(bridge.Gone):
            await self.bridge.call("echo", {})

    async def test_stops_a_program_that_outlives_its_input(self):
        await self.started("stubborn")
        process = self.bridge.process
        with unittest.mock.patch.object(bridge, "EXIT_SECONDS", 0.2):
            await self.bridge.stop()
        self.assertIsNotNone(process.returncode)
        self.assertIsNone(self.bridge.process)


class ProgramTest(unittest.TestCase):
    def test_runs_the_program_built_for_this_system(self):
        self.assertEqual(bridge.platform_folder("linux", "x86_64"), "linux-x86_64")
        self.assertEqual(bridge.platform_folder("darwin", "arm64"), "macos-universal")
        self.assertIsNone(bridge.platform_folder("linux", "aarch64"))
        self.assertIsNone(bridge.platform_folder("win32", "AMD64"))

    def test_finds_no_program_that_is_not_there_to_run(self):
        with tempfile.TemporaryDirectory() as folder:
            self.assertIsNone(bridge.program(Path(folder)))


BUILT = bridge.program(ROOT)


@unittest.skipUnless(BUILT, "needs the program built for this system in bin/")
class BuiltTest(unittest.IsolatedAsyncioTestCase):
    """The compiled backend keeps a value as the Python one does."""

    async def test_keeps_a_value_as_python_does(self):
        with tempfile.TemporaryDirectory() as folder:
            env = {
                **os.environ,
                "HOME": folder,
                "SHPS_PLUGIN_ID": "quicklayer",
                "SHPS_PLUGIN_DIR": str(ROOT),
                "SHPS_PLUGIN_SETTINGS_DIR": folder,
                "SHPS_PLUGIN_RUNTIME_DIR": folder,
                "SHPS_PLUGIN_LOG_DIR": folder,
            }
            program = bridge.Bridge()
            self.assertTrue(await program.start(BUILT, env))
            value = {"é": [1.5, 1e16, None]}
            await program.call("write_value", {"name": "settings/values", "value": value})
            self.assertEqual(await program.call("read_value", {"name": "settings/values"}), value)
            await program.stop()
            stored = Path(folder, "settings", "values.json").read_text()
            self.assertEqual(stored, json.dumps(value, separators=(",", ":")))


if __name__ == "__main__":
    unittest.main()
