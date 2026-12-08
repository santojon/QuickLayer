import asyncio
import json
import logging
import os
import sys
import tempfile
import types
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

import quicklayer_files as files  # noqa: E402


class ValuesTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.values = files.Values(self.folder.name)

    def tearDown(self):
        self.folder.cleanup()

    def test_reads_back_what_it_wrote_and_nothing_after_a_remove(self):
        self.assertIsNone(self.values.read("history/raw"))
        self.values.write("history/raw", [{"kind": "run.stop"}])
        self.assertEqual(self.values.read("history/raw"), [{"kind": "run.stop"}])
        self.values.remove("history/raw")
        self.values.remove("history/raw")
        self.assertIsNone(self.values.read("history/raw"))

    def test_leaves_only_the_file_after_a_write(self):
        self.values.write("settings/values", {"retentionDays": 90})
        self.assertEqual(os.listdir(Path(self.folder.name, "settings")), ["values.json"])

    def test_refuses_a_name_outside_its_folders(self):
        for name in ["../secret", "history", "history/../../x", "History/raw", "a/b/c", "/etc/x"]:
            with self.assertRaises(ValueError, msg=name):
                self.values.read(name)

    def test_keeps_the_old_file_when_a_write_fails(self):
        self.values.write("history/meta", {"schema": 2})
        with self.assertRaises(TypeError):
            self.values.write("history/meta", {"bad": object()})
        self.assertEqual(self.values.read("history/meta"), {"schema": 2})

    def test_derives_one_opaque_id_per_account_and_install(self):
        first = self.values.account_id("76561198000000001")
        self.assertRegex(first, r"^[0-9a-f]{32}$")
        self.assertEqual(self.values.account_id("76561198000000001"), first)
        self.assertNotEqual(self.values.account_id("76561198000000002"), first)
        with tempfile.TemporaryDirectory() as other:
            self.assertNotEqual(files.Values(other).account_id("76561198000000001"), first)
        with self.assertRaises(ValueError):
            self.values.account_id("12345")


class HomeFilesTest(unittest.TestCase):
    def setUp(self):
        self.home = tempfile.TemporaryDirectory()
        self.root = self.home.name

    def tearDown(self):
        self.home.cleanup()

    def test_saves_and_opens_a_file_inside_the_home_folder(self):
        folder = Path(self.root, "Documents")
        folder.mkdir()
        name = files.save_text(self.root, str(folder), "quicklayer-history.json", '{"a":1}')
        self.assertEqual(name, "quicklayer-history.json")
        self.assertEqual(files.open_text(self.root, str(folder / name)), '{"a":1}')

    def test_refuses_a_place_outside_the_home_folder(self):
        with tempfile.TemporaryDirectory() as elsewhere:
            with self.assertRaises(PermissionError):
                files.save_text(self.root, elsewhere, "history.json", "{}")
            with self.assertRaises(PermissionError):
                files.open_text(self.root, str(Path(self.root, "..", Path(elsewhere).name, "x")))

    def test_saves_a_full_backup_under_its_own_extension(self):
        name = files.save_text(self.root, self.root, "quicklayer-2026-12-11.slvault", "{}")
        self.assertEqual(name, "quicklayer-2026-12-11.slvault")
        self.assertEqual(files.open_text(self.root, str(Path(self.root, name))), "{}")

    def test_refuses_a_name_that_is_not_a_plain_history_or_backup_file(self):
        for name in ["../x.json", "x.txt", ".hidden.json", "a/b.json", "x.slvault.zip"]:
            with self.assertRaises(ValueError, msg=name):
                files.save_text(self.root, self.root, name, "{}")

    def test_refuses_a_file_larger_than_any_history(self):
        big = Path(self.root, "big.json")
        big.write_bytes(b" " * (files.MAX_READ + 1))
        with self.assertRaises(ValueError):
            files.open_text(self.root, str(big))


class PluginTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        loader = types.ModuleType("decky")
        loader.logger = logging.getLogger("loader")
        loader.DECKY_PLUGIN_SETTINGS_DIR = self.folder.name
        sys.modules["decky"] = loader
        os.environ.pop("DECKY_PLUGIN_SETTINGS_DIR", None)
        sys.path.insert(0, str(ROOT))
        import main

        main.decky = loader
        main.values.cache_clear()
        self.plugin = main.Plugin()

    def tearDown(self):
        self.folder.cleanup()

    def test_takes_its_arguments_as_one_dictionary_or_as_keywords(self):
        run = asyncio.run
        run(self.plugin.write_value({"name": "settings/values", "value": {"a": 1}}))
        self.assertEqual(run(self.plugin.read_value(name="settings/values")), {"a": 1})
        stored = Path(self.folder.name, "settings", "values.json").read_text()
        self.assertEqual(json.loads(stored), {"a": 1})

    def test_answers_the_home_folder(self):
        self.assertEqual(asyncio.run(self.plugin.user_folder()), str(Path.home()))


if __name__ == "__main__":
    unittest.main()
