import asyncio
import json
import os
import sys
import tempfile
import time
import types
import unittest
import unittest.mock
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "backend")]
sys.modules.setdefault("decky", types.SimpleNamespace(logger=unittest.mock.Mock()))

import quicklayer_bridge as bridge  # noqa: E402

import main  # noqa: E402

# A stand-in for the program: answers `echo` with its arguments, the slow one after the next,
# refuses `bad`, ends on `end`, says `long` in one long line and, as `stubborn`, outlives the end
# of its input.
STAND_IN = """
import json, sys, time
if "broken" in sys.argv:
    sys.exit(1)
held = []
for line in sys.stdin:
    asked = json.loads(line)
    method, reply = asked["method"], {"id": asked["id"], "ok": True, "result": asked["args"]}
    if method == "end":
        sys.exit(1)
    if method == "bad":
        reply = {"id": asked["id"], "ok": False, "error": "refused"}
    if method == "long":
        reply["result"] = "x" * 100_000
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

    async def echoed(self) -> None:
        self.assertEqual(await self.bridge.call("echo", {"n": 1}), {"n": 1})

    async def end(self) -> None:
        with self.assertRaisesRegex(bridge.Gone, "before it answered"):
            await self.bridge.call("end", {})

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

    async def test_fails_what_waits_as_the_program_ends_and_starts_it_for_the_next_call(self):
        await self.started()
        slow = asyncio.create_task(self.bridge.call("slow", {}))
        await asyncio.sleep(0.05)
        await self.end()
        with self.assertRaises(bridge.Gone):
            await slow
        self.assertEqual(self.bridge.status(), "stopped")
        await self.echoed()
        self.assertEqual(self.bridge.status(), "running")

    async def test_starts_one_program_for_calls_made_at_once(self):
        await self.started()
        await self.end()
        await asyncio.gather(*(self.echoed() for _ in range(5)))
        self.assertEqual(len(self.bridge.starts), 2)

    async def test_starts_a_program_that_keeps_ending_a_few_times_a_minute(self):
        await self.started("broken")
        for _ in range(20):
            with self.assertRaises(bridge.Gone):
                await self.bridge.call("echo", {})
            await asyncio.sleep(0.01)
        self.assertEqual(len(self.bridge.starts), bridge.MOST_STARTS)
        with self.assertRaisesRegex(bridge.Gone, "keeps stopping"):
            await self.bridge.call("echo", {})
        stand_in(self.folder.name)
        self.bridge.starts = [at - bridge.STARTS_SECONDS for at in self.bridge.starts]
        await self.echoed()

    async def test_starts_again_at_once_when_asked_to(self):
        await self.started("broken")
        self.bridge.starts = [time.monotonic()] * bridge.MOST_STARTS
        stand_in(self.folder.name)
        self.assertEqual(await self.bridge.start_again(), "running")
        await self.echoed()

    async def test_ends_a_program_whose_reply_is_too_long(self):
        with unittest.mock.patch.object(bridge, "LINE_LIMIT", 1024):
            await self.started()
            with self.assertRaises(bridge.Gone):
                await self.bridge.call("long", {})
        await self.echoed()

    async def test_tells_a_missing_program(self):
        for path in (None, Path(self.folder.name, "none")):
            self.assertFalse(await self.bridge.start(path, {}))
            self.assertEqual(self.bridge.status(), "missing")
            with self.assertRaisesRegex(bridge.Gone, "missing"):
                await self.bridge.call("echo", {})

    async def test_stops_a_program_that_outlives_its_input_and_starts_no_other(self):
        await self.started("stubborn")
        process = self.bridge.run.process
        with unittest.mock.patch.object(bridge, "EXIT_SECONDS", 0.2):
            await self.bridge.stop()
        self.assertIsNotNone(process.returncode)
        with self.assertRaises(bridge.Gone):
            await self.bridge.call("echo", {})


class ProgramTest(unittest.TestCase):
    def test_names_the_program_built_for_the_system(self):
        def name(system: str, machine: str) -> str | None:
            path = bridge.program_path(Path("/plugin"), system, machine)
            return path and path.relative_to("/plugin/bin").as_posix()

        self.assertEqual(name("linux", "x86_64"), "linux-x86_64/quicklayer-backend")
        self.assertEqual(name("darwin", "arm64"), "macos-universal/quicklayer-backend")
        self.assertEqual(name("win32", "AMD64"), "windows-x86_64/quicklayer-backend.exe")
        self.assertIsNone(name("linux", "aarch64"))


class PluginTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.plugin = main.Plugin()
        self.plugin.backend = bridge.Bridge()

    async def asyncTearDown(self):
        await self.plugin._unload()
        self.folder.cleanup()

    async def test_hands_over_the_arguments_as_one_dictionary_or_as_keywords(self):
        self.plugin.backend.call = unittest.mock.AsyncMock()
        await self.plugin.read_value({"name": "a/b"})
        await self.plugin.read_value(name="a/b")
        calls = [call.args for call in self.plugin.backend.call.call_args_list]
        self.assertEqual(calls, [("read_value", {"name": "a/b"})] * 2)

    async def test_gives_the_program_the_folders_of_the_loader(self):
        given = {
            "DECKY_PLUGIN_SETTINGS_DIR": "/loader/settings/QuickLayer",
            "DECKY_PLUGIN_RUNTIME_DIR": "/loader/data/QuickLayer",
        }
        with unittest.mock.patch.dict(os.environ, given):
            env = main.program_env()
        self.assertEqual(env["SHPS_PLUGIN_SETTINGS_DIR"], "/loader/settings/QuickLayer")
        self.assertEqual(env["QUICKLAYER_PLUGINS_DATA"], "/loader/data")
        self.assertEqual(env["QUICKLAYER_PLUGINS_SETTINGS"], "/loader/settings")

    async def test_answers_no_call_as_empty_without_the_program(self):
        with unittest.mock.patch.object(main.bridge, "program_path", return_value=None):
            await self.plugin._main()
        self.assertEqual(await self.plugin.backend_status(), "missing")
        self.assertEqual(await self.plugin.start_backend(), "missing")
        with self.assertRaises(bridge.Gone):
            await self.plugin.read_value({"name": "history/raw"})


BUILT = bridge.program_path(ROOT)


@unittest.skipUnless(BUILT and BUILT.is_file(), "needs the program built for this system in bin/")
class BuiltTest(unittest.IsolatedAsyncioTestCase):
    async def test_knows_every_method_and_keeps_a_value(self):
        with tempfile.TemporaryDirectory() as folder:
            env = {"HOME": folder, "DECKY_PLUGIN_SETTINGS_DIR": str(Path(folder, "settings"))}
            plugin = main.Plugin()
            plugin.backend = bridge.Bridge()
            with unittest.mock.patch.dict(os.environ, env):
                await plugin._main()
            value = {"é": [1.5, 1e16, None]}
            await plugin.write_value({"name": "settings/values", "value": value})
            self.assertEqual(await plugin.read_value({"name": "settings/values"}), value)
            stored = Path(folder, "settings", "settings", "values.json").read_text()
            self.assertEqual(stored, json.dumps(value, separators=(",", ":")))
            own = ("backend_status", "start_backend", "latest_release", "download_release")
            methods = [name for name in vars(main.Plugin) if not name.startswith("_")]
            for method in set(methods) - {"backend", *own}:
                try:
                    await plugin.backend.call(method, {})
                except RuntimeError as error:
                    self.assertNotIn("unknown", str(error).lower(), method)
            await plugin._unload()


if __name__ == "__main__":
    unittest.main()
