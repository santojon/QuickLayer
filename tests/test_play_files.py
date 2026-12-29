import asyncio
import json
import logging
import os
import sqlite3
import struct
import sys
import tempfile
import threading
import types
import unittest
import unittest.mock
import warnings
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

import quicklayer_files as files  # noqa: E402
import quicklayer_play_chosen as play_chosen  # noqa: E402
import quicklayer_play_files as play_files  # noqa: E402
import quicklayer_play_tables as play_tables  # noqa: E402
import quicklayer_reading as reading  # noqa: E402

FIRST, SECOND = play_files.PLACES
PROGRAM, NAME = Path(SECOND).parts[0], Path(SECOND).name
ACCOUNT = "76561190000000001"
OTHER = "76561190000000002"


def tree_of(folder: Path) -> dict[str, tuple]:
    """Every file and folder below with its size and last change, to tell nothing changed."""
    found = {}
    for path in sorted(folder.rglob("*")):
        about = path.lstat()
        found[str(path.relative_to(folder))] = (about.st_size, about.st_mtime_ns, about.st_ino)
    return found


def until_over(turn: reading.Reading) -> str:
    turn.stopped.wait(10)
    turn.check()
    return ""


class DataFolder(unittest.TestCase):
    """A stand-in for the loader's data folder, with a folder outside it."""

    def setUp(self):
        self.scratch = tempfile.TemporaryDirectory()
        self.top = Path(self.scratch.name).resolve()
        self.data = self.top / "data"
        self.data.mkdir()

    def tearDown(self):
        self.scratch.cleanup()

    def plant(self, place: str, account: str, body: bytes = b"kept") -> Path:
        path = self.data / place.format(account=account)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(body)
        return path


class FoundTest(DataFolder):
    def found(self, place: str = SECOND) -> list[dict]:
        return play_files.found_at(self.data, place)

    def test_tells_each_accounts_database_its_size_and_date(self):
        path = self.plant(SECOND, ACCOUNT)
        beside = path.with_name(path.name + "-wal")
        beside.write_bytes(b"the last sessions")
        os.utime(path, (1000, 1000))
        os.utime(beside, (2000, 2000))
        self.plant(SECOND, OTHER)
        first, second = self.found()
        self.assertEqual(first, {"account": ACCOUNT, "size": 21, "modified": 2_000_000})
        self.assertEqual(second["account"], OTHER)
        self.assertEqual(self.found(FIRST), [])

    def test_finds_nothing_where_the_program_is_not(self):
        self.assertEqual(self.found(), [])
        self.assertEqual(play_files.found_at(self.data / "none", SECOND), [])

    def test_opens_no_file_and_leaves_the_folder_as_it_was(self):
        path = self.plant(FIRST, ACCOUNT)
        path.with_name(files.NEVER_READ[0]).write_text("{}")
        path.chmod(0)
        before = tree_of(self.data)
        self.assertEqual([kept["account"] for kept in self.found(FIRST)], [ACCOUNT])
        self.assertEqual(tree_of(self.data), before)

    def test_leaves_out_folders_that_name_no_account(self):
        for name in ["guest", "7656119", ACCOUNT + "0", ACCOUNT + "\n"]:
            self.plant(SECOND, name)
        (self.data / PROGRAM / "users" / OTHER).mkdir()
        self.assertEqual(self.found(), [])

    def test_follows_no_link(self):
        outside = self.top / "outside"
        outside.mkdir()
        (outside / NAME).write_bytes(b"elsewhere")
        users = self.data / PROGRAM / "users"
        users.mkdir(parents=True)
        (users / ACCOUNT).symlink_to(outside)
        (users / OTHER).mkdir()
        (users / OTHER / NAME).symlink_to(outside / NAME)
        self.assertEqual(self.found(), [])

    def test_finds_nothing_in_a_program_folder_linked_elsewhere(self):
        self.plant(SECOND, ACCOUNT)
        (self.data / PROGRAM).rename(self.top / "moved")
        (self.data / PROGRAM).symlink_to(self.top / "moved")
        self.assertEqual(self.found(), [])

    def test_refuses_any_other_place(self):
        for place in ["Other/{account}/a.db", "../{account}/" + NAME, SECOND + "x", ""]:
            self.assertEqual(self.found(place), [], place)


ASKED = {"plays": ["game", "begun", "seconds"], "names": ["game", "name"]}
ROW = {"game": "10", "begun": "2026-12-10T20:00:00", "seconds": 1800}


def write_play(link: sqlite3.Connection, *rows: tuple) -> None:
    link.execute("CREATE TABLE IF NOT EXISTS plays (begun, seconds, game, private)")
    link.executemany("INSERT INTO plays VALUES (?, ?, ?, 'kept out')", rows)
    link.commit()


class KeptTest(DataFolder):
    def setUp(self):
        super().setUp()
        self.scratch_folder = self.top / "own"
        self.path = self.plant(SECOND, ACCOUNT, b"")

    def write(self, *rows: tuple) -> None:
        link = sqlite3.connect(self.path)
        write_play(link, *(rows or [("2026-12-10T20:00:00", 1800, "10")]))
        link.close()

    def read(self, account: str = ACCOUNT, tables: dict | None = None, turn=None) -> dict:
        """The answer to a reading, after which nothing is left of ours or changed of theirs."""
        given = {
            "place": SECOND,
            "account": account,
            "format": "some-tables",
            "tables": tables or ASKED,
        }
        before = tree_of(self.data)
        answer = reading.answer(
            lambda turn: play_files.read_kept(self.data, self.scratch_folder, given, turn),
            turn or reading.Reading(),
        )
        self.assertEqual(tree_of(self.data), before)
        self.assertEqual(list(self.scratch_folder.glob("*")), [])
        return answer

    def tables(self, **more) -> dict:
        answer = self.read(**more)
        self.assertTrue(answer["ok"], answer)
        return json.loads(answer["text"])["tables"]

    def refused(self, reason: str, **more) -> None:
        self.assertEqual(self.read(**more), {"ok": False, "reason": reason})

    def test_gives_the_tables_asked_for_as_one_json_text(self):
        self.write()
        document = json.loads(self.read()["text"])
        self.assertRegex(document.pop("copied_at"), r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$")
        self.assertEqual(
            document,
            {"format": "some-tables", "account": ACCOUNT, "tables": {"plays": [ROW]}},
        )

    def test_reads_what_is_still_beside_the_database(self):
        link = sqlite3.connect(self.path)
        self.addCleanup(link.close)
        link.execute("PRAGMA journal_mode = WAL")
        link.execute("PRAGMA wal_autocheckpoint = 0")
        write_play(link, ("2026-12-10T20:00:00", 1800, "10"))
        self.assertTrue(self.path.with_name(NAME + "-wal").stat().st_size)
        self.assertEqual(self.tables(), {"plays": [ROW]})

    def test_reads_a_database_marked_for_a_wal_it_no_longer_has(self):
        link = sqlite3.connect(self.path)
        link.execute("PRAGMA journal_mode = WAL")
        write_play(link, ("2026-12-10T20:00:00", 1800, "10"))
        link.close()
        self.assertFalse(self.path.with_name(NAME + "-wal").exists())
        self.assertEqual(self.tables(), {"plays": [ROW]})

    def test_leaves_out_the_tables_and_columns_the_database_lacks(self):
        self.write()
        asked = {"plays": ["game", "mark"], "names": ["name"], "versions": ["id"]}
        self.assertEqual(self.tables(tables=asked), {"plays": [{"game": "10"}]})

    def test_gives_nothing_for_a_view_named_as_a_table(self):
        link = sqlite3.connect(self.path)
        link.execute("CREATE VIEW plays AS SELECT 1 AS game")
        link.close()
        self.assertEqual(self.tables(), {})

    def test_gives_nothing_for_a_virtual_table_named_as_a_table(self):
        link = sqlite3.connect(self.path)
        try:
            link.execute("CREATE VIRTUAL TABLE plays USING fts5(game)")
        except sqlite3.OperationalError:
            self.skipTest("this SQLite has no virtual table to make")
        finally:
            link.close()
        self.assertEqual(self.tables(), {})

    def test_keeps_texts_and_numbers_and_empties_the_rest(self):
        self.write((None, float("inf"), b"\x00"), ("café", 1.5, "10"))
        self.assertEqual(
            self.tables()["plays"],
            [
                {"game": None, "begun": None, "seconds": None},
                {"game": "10", "begun": "café", "seconds": 1.5},
            ],
        )

    def test_refuses_more_than_an_import_takes(self):
        self.write(*[("2026-12-10T20:00:00", 60, "10")] * 3)
        with unittest.mock.patch.object(play_tables, "MAX_ROWS", 2):
            self.refused("too-many")
        with unittest.mock.patch.object(play_tables, "MAX_TEXT", 40):
            self.refused("too-large")
        with unittest.mock.patch.object(play_files, "MAX_DATABASE", 100):
            self.refused("too-large")

    def test_copies_nothing_of_a_database_too_large(self):
        for end in play_files.SIDES:
            self.write()
            with open(f"{self.path}{end}", "ab") as grown:
                grown.truncate(play_files.MAX_DATABASE + 1)
            with unittest.mock.patch.object(reading.Reading, "pour") as copied:
                self.refused("too-large")
            self.assertLessEqual(copied.call_count, play_files.SIDES.index(end))
            Path(f"{self.path}{end}").unlink()

    def test_tells_a_database_with_a_journal_beside_it(self):
        self.write()
        journal = self.path.with_name(self.path.name + "-journal")
        journal.write_bytes(b"")
        self.assertEqual(self.tables(), {"plays": [ROW]})
        journal.write_bytes(b"pages")
        self.refused("unsettled")

    def test_tells_a_database_whose_journal_stays_once_done(self):
        link = sqlite3.connect(self.path)
        link.execute("PRAGMA journal_mode = PERSIST")
        write_play(link, ("2026-12-10T20:00:00", 1800, "10"))
        link.close()
        self.refused("unsettled")

    def test_refuses_a_cell_larger_than_any(self):
        self.write(("x" * (play_tables.MAX_CELL + 1), 60, "10"))
        self.refused("too-large")

    def test_tells_a_damaged_database(self):
        self.path.write_bytes(b"not a database at all" * 100)
        self.refused("damaged")
        self.path.unlink()
        self.write(*[("2026-12-10T20:00:00", 60, "10")] * 2000)
        self.path.write_bytes(self.path.read_bytes()[:9000])
        self.refused("damaged")

    def test_tells_a_database_that_is_not_there_or_not_readable(self):
        self.refused("missing", account=OTHER)
        self.path.chmod(0)
        self.refused("unreadable")
        self.path.unlink()
        self.refused("missing")

    def test_copies_again_a_database_written_meanwhile(self):
        self.write()
        given = play_files.copy_sides
        for writes, ends in [(1, "ok"), (play_files.TRIES, "in-use")]:
            left = iter(range(writes))

            def busy(folder, name, copy, turn, left=left):
                given(folder, name, copy, turn)
                if next(left, None) is not None:
                    write_play(self.link, ("2026-12-11T20:00:00", 60, "10"))

            self.link = sqlite3.connect(self.path)
            with (
                unittest.mock.patch.object(play_files, "copy_sides", busy),
                tempfile.TemporaryDirectory() as own,
                play_files.folder_in(self.path.parent, []) as folder,
            ):
                args = (folder, self.path.name, Path(own), reading.Reading())
                answer = reading.answer(lambda _, args=args: play_files.copy_database(*args), None)
                self.assertEqual(answer.get("reason", "ok"), ends)
            self.link.close()

    def test_refuses_links_and_what_is_no_file(self):
        self.write()
        outside = self.top / "outside.db"
        self.path.rename(outside)
        self.path.symlink_to(outside)
        self.refused("missing")
        self.path.unlink()
        os.mkfifo(self.path)
        self.refused("missing")
        self.path.unlink()
        self.path.parent.rename(self.top / "moved")
        self.path.parent.symlink_to(self.top / "moved")
        self.refused("unreadable")

    def test_takes_no_name_that_could_be_a_path_or_a_query(self):
        for tables in [{}, [], {'plays" --': ["id"]}, {"plays": ["id, x"]}, {"a": []}]:
            with self.assertRaises(ValueError, msg=tables):
                play_tables.checked(tables)
        for account in ["..", "7656119", None, ACCOUNT + "/.."]:
            with self.assertRaises(ValueError, msg=account):
                play_files.account_folder(account)

    def test_ends_when_stopped_or_out_of_time(self):
        self.write()
        stopped = reading.Reading()
        stopped.stopped.set()
        self.refused("stopped", turn=stopped)
        self.refused("timed-out", turn=reading.Reading(-1))

    def test_refuses_only_the_reading_where_python_has_no_sqlite(self):
        self.write()
        with unittest.mock.patch.dict(sys.modules, {"sqlite3": None}):
            self.refused("unsupported")

    def test_clears_the_copies_a_cut_reading_left(self):
        left = self.scratch_folder / f"{play_files.COPIES}old"
        left.mkdir(parents=True)
        (left / "copy.db").write_bytes(b"kept")
        (self.scratch_folder / "secret").write_text("own")
        play_files.clear_copies(self.scratch_folder)
        self.assertEqual(os.listdir(self.scratch_folder), ["secret"])

    def test_clears_them_before_another_reading_too(self):
        (self.scratch_folder / f"{play_files.COPIES}old").mkdir(parents=True)
        self.write()
        self.assertTrue(self.read()["ok"])


DEEP = b'{"a":' * 100_000 + b"1" + b"}" * 100_000
MANIFEST = {"made": "elsewhere", "count": 1}


class ChosenTest(DataFolder):
    """The data folder stands in for the home."""

    def setUp(self):
        super().setUp()
        self.scratch_folder = self.top / "own"
        self.plugins = self.data / "plugins"

    def database(self) -> Path:
        path = self.data / "play.db"
        link = sqlite3.connect(path)
        write_play(link, ("2026-12-10T20:00:00", 1800, "10"))
        link.close()
        return path

    def archive(self, *entries: tuple, name: str = "play.zip") -> Path:
        """An archive of the entries given, or of a manifest and a database."""
        path = self.data / name
        packed = [("manifest.json", json.dumps(MANIFEST)), ("play.db", b"")]
        with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as made:
            with warnings.catch_warnings():
                # zipfile tells of a name written twice.
                warnings.simplefilter("ignore")
                for entry, body in entries or packed:
                    made.writestr(entry, body)
        return path

    def read(self, path: Path, **more) -> dict:
        given = {
            "path": str(path),
            "endings": [".json", ".zip", ".db"],
            "never": ["other.json"],
            "format": "some-tables",
            "tables": ASKED,
            "archive": {"manifest": "manifest.json", "database": "play.db"},
            **more,
        }
        before = tree_of(self.data)
        answer = reading.answer(
            lambda turn: play_chosen.read_chosen(
                str(self.data), [self.plugins], self.scratch_folder, given, turn
            ),
            reading.Reading(),
        )
        self.assertEqual(tree_of(self.data), before)
        self.assertEqual(list(self.scratch_folder.glob("*")), [])
        return answer

    def refused(self, reason: str, path: Path, **more) -> None:
        self.assertEqual(self.read(path, **more), {"ok": False, "reason": reason})

    def test_gives_an_exports_text_as_it_is(self):
        path = self.data / "Play.JSON"
        path.write_text('{"name": "café"}', encoding="utf-8")
        self.assertEqual(self.read(path), {"ok": True, "text": '{"name": "café"}'})
        path.write_bytes(b"\xff\xfe")
        self.refused("damaged", path)
        with unittest.mock.patch.object(play_chosen, "MAX_EXPORT", 1):
            self.refused("too-large", path)

    def test_never_reads_a_key_whatever_the_caller_leaves_out(self):
        for name in [*files.NEVER_READ, files.NEVER_READ[0].upper()]:
            folder = self.data / name.swapcase()
            folder.mkdir(exist_ok=True)
            secret = folder / name
            secret.write_text("{}")
            linked = folder / "play.json"
            linked.symlink_to(secret)
            for path in [secret, linked]:
                self.refused("not-this-source", path, never=[], endings=[".json", ""])
            linked.unlink()

    def test_never_reads_the_names_the_caller_adds(self):
        path = self.data / "other.json"
        path.write_text("{}")
        self.refused("not-this-source", path, never=["other.json"])

    def test_refuses_the_plugins_own_folders(self):
        kept = self.plugins / "some" / "play.json"
        kept.parent.mkdir(parents=True)
        kept.write_text("{}")
        self.refused("unreadable", kept)
        linked = self.data / "play.json"
        linked.symlink_to(kept)
        self.refused("unreadable", linked)

    def test_reads_only_what_it_checked(self):
        folder = self.data / "folder"
        folder.mkdir()
        (folder / "play.json").write_text("{}")
        outside = self.top / "outside"
        outside.mkdir()
        (outside / "play.json").write_text("outside")
        checked = play_chosen.check_ending

        def swap(target, given):
            checked(target, given)
            folder.rename(self.data / "moved")
            folder.symlink_to(outside)

        given = {"path": str(folder / "play.json"), "endings": [".json"], "never": []}
        with unittest.mock.patch.object(play_chosen, "check_ending", swap):
            answer = reading.answer(
                lambda turn: play_chosen.read_chosen(str(self.data), [], self.top, given, turn),
                reading.Reading(),
            )
        self.assertEqual(answer, {"ok": False, "reason": "unreadable"})

    def test_refuses_another_ending_and_a_file_outside_the_home(self):
        self.refused("not-this-source", self.database(), endings=[".json"])
        plain = self.data / "play.txt"
        plain.write_text("")
        self.refused("not-this-source", plain, endings=[".txt"])
        outside = self.top / "play.json"
        outside.write_text("{}")
        self.refused("unreadable", outside)
        self.refused("missing", self.data / "none.json")

    def test_refuses_what_is_no_file(self):
        (self.data / "folder.json").mkdir()
        self.refused("unreadable", self.data / "folder.json")
        os.mkfifo(self.data / "pipe.json")
        self.refused("unreadable", self.data / "pipe.json")

    def test_reads_a_database_picked_by_hand_without_an_account(self):
        document = json.loads(self.read(self.database())["text"])
        self.assertEqual(sorted(document), ["copied_at", "format", "tables"])
        self.assertEqual(document["tables"], {"plays": [ROW]})

    def test_reads_the_database_an_archive_packs_with_its_manifest(self):
        body = self.database().read_bytes()
        packed = [("manifest.json", json.dumps(MANIFEST)), ("play.db", body), ("art/1.png", b"x")]
        answer = self.read(self.archive(*packed))
        self.assertEqual(
            json.loads(answer["text"]),
            {"format": "some-tables", "manifest": MANIFEST, "tables": {"plays": [ROW]}},
        )

    def test_refuses_an_archive_that_reaches_outside_itself(self):
        link = zipfile.ZipInfo("art")
        link.external_attr = 0o120777 << 16
        for entry in ["../play.db", "/play.db", "art\\..\\x", "art/../../x", link]:
            self.refused("unsafe", self.archive((entry, b"")))
        self.refused("unsafe", self.archive(("play.db", b""), ("play.db", b"")))

    def test_never_takes_a_key_out_of_an_archive(self):
        key = files.NEVER_READ[0]
        for name in [key, key.upper(), f"folder/{key}", files.NEVER_READ[1]]:
            path = self.archive((name, b"{}"), ("manifest.json", b"{}"), ("play.db", b""))
            asked = {"manifest": "manifest.json", "database": "play.db"}
            self.assertTrue(self.read(path)["ok"])
            for part in asked:
                self.refused("not-this-source", path, archive={**asked, part: name}, never=[])
        self.refused("not-this-source", path, never=["manifest.json"])

    def test_refuses_an_archive_without_the_two_files(self):
        self.refused("not-this-source", self.archive(("manifest.json", b"{}")))
        self.refused("not-this-source", self.archive(("play.db", b"")))

    def test_refuses_an_archive_that_grows_past_the_limits(self):
        path = self.archive()
        with unittest.mock.patch.object(play_chosen, "MAX_MANIFEST", 10):
            self.refused("too-large", path)
        with unittest.mock.patch.object(play_chosen, "MAX_LISTING", 10):
            self.refused("too-large", path)
        with unittest.mock.patch.object(play_chosen, "MAX_ENTRIES", 1):
            self.refused("too-large", path)
        grown = self.archive(("manifest.json", b"{}"), ("play.db", bytes(1_000_000)))
        self.assertLess(grown.stat().st_size, 5000)
        with unittest.mock.patch.object(play_files, "MAX_DATABASE", 999_999):
            self.refused("too-large", grown)

    def test_refuses_the_record_of_a_larger_archive(self):
        path = self.archive()
        body = path.read_bytes()
        at = body.rfind(play_chosen.END)
        path.write_bytes(body[:at] + play_chosen.LARGER + bytes(16) + body[at:])
        self.refused("too-large", path)

    def test_builds_no_listing_past_the_limits_whatever_the_end_says(self):
        path = self.data / "many.zip"
        entry = play_chosen.ENTRY + bytes(24) + struct.pack("<3H", 1, 0, 0) + bytes(12) + b"a"
        count = play_chosen.MAX_ENTRIES + 1
        listing = entry * count
        sizes = (44, 45, 45, 0, 0, count, count, len(listing), 0)
        larger = struct.pack("<4sQ2H2L4Q", b"PK\6\6", *sizes)
        locator = struct.pack("<4sLQL", play_chosen.LARGER, 0, len(listing), 1)
        most = play_chosen.MAX_COMMENT
        for said, extra, note, reason in [
            (len(listing), b"", 0, "too-large"),
            (0, larger + locator, 0, "too-large"),
            (0, larger + locator, most, "too-large"),
            # One byte more than a comment holds, which some zipfiles look past.
            (0, larger + locator, most + 1, "damaged"),
        ]:
            told = min(note, most)
            end = struct.pack("<4s4H2LH", play_chosen.END, 0, 0, 1, 1, said, 0, told)
            path.write_bytes(listing + extra + end + b" " * note)
            with unittest.mock.patch.object(play_chosen.zipfile, "ZipFile") as built:
                self.refused(reason, path)
            built.assert_not_called()

    def test_refuses_bytes_after_the_end_of_an_archive(self):
        path = self.archive()
        whole = path.read_bytes()
        for more in [1, play_chosen.MAX_COMMENT + 1]:
            path.write_bytes(whole + bytes(more))
            self.refused("damaged", path)

    def test_tells_an_entry_packed_another_way(self):
        path = self.data / "play.zip"
        for packed in [zipfile.ZIP_BZIP2, zipfile.ZIP_LZMA]:
            with zipfile.ZipFile(path, "w", packed) as made:
                made.writestr("manifest.json", "{}")
                made.writestr("play.db", "")
            self.refused("damaged", path)

    def test_tells_a_request_that_is_not_one(self):
        archive, database = self.archive(), self.database()
        for more in [{"archive": None}, {"archive": {}}, {"tables": {}}, {"tables": "all"}]:
            self.refused("bad-request", archive, **more)
        self.refused("bad-request", database, tables=None)
        self.refused("bad-request", database, endings=None)
        self.refused("bad-request", Path("play\0.db"))

    def test_refuses_an_entry_that_adds_too_much(self):
        entry = zipfile.ZipInfo("play.db")
        for size, reason in [
            (play_chosen.MAX_EXTRA, None),
            (play_chosen.MAX_EXTRA + 4, "too-large"),
        ]:
            entry.extra = struct.pack("<2H", 0x9999, size - 4) + bytes(size - 4)
            answer = self.read(self.archive(("manifest.json", b"{}"), (entry, b"")))
            self.assertEqual(answer.get("reason"), reason)

    def test_counts_no_entries_once_stopped(self):
        with open(self.archive(), "rb") as source:
            with self.assertRaises(reading.Refused):
                play_chosen.check_listing(source, reading.Reading(-1))

    def test_tells_a_damaged_archive(self):
        path = self.archive()
        whole = path.read_bytes()
        for body in [b"", b"PK", whole[:-30], whole[-22:], b"\0" * 60 + whole[60:]]:
            path.write_bytes(body)
            self.refused("damaged", path)
        for manifest in [b"{", b'{"a": NaN}', b'{"a": 1e999}', b'"\\ud800"', DEEP]:
            self.refused("damaged", self.archive(("manifest.json", manifest), ("play.db", b"")))


class BackendTest(DataFolder):
    def setUp(self):
        super().setUp()
        loader = types.ModuleType("decky")
        loader.logger = logging.getLogger("loader")
        loader.DECKY_PLUGIN_SETTINGS_DIR = str(self.top / "settings")
        loader.DECKY_PLUGIN_RUNTIME_DIR = str(self.data / "QuickLayer")
        loaded = unittest.mock.patch.dict(sys.modules, {"decky": loader})
        loaded.start()
        self.addCleanup(loaded.stop)
        for name in ("DECKY_PLUGIN_SETTINGS_DIR", "DECKY_PLUGIN_RUNTIME_DIR"):
            os.environ.pop(name, None)
        sys.path.insert(0, str(ROOT))
        import main

        main.decky = loader
        main.values.cache_clear()
        self.main = main
        self.plugin = main.Plugin()

    def test_looks_beside_the_plugins_own_data(self):
        self.plant(SECOND, ACCOUNT)
        found = asyncio.run(self.plugin.find_play_history({"place": SECOND}))
        self.assertEqual([kept["account"] for kept in found], [ACCOUNT])

    def test_reads_a_database_and_logs_nothing_of_it(self):
        link = sqlite3.connect(self.plant(SECOND, ACCOUNT, b""))
        write_play(link, ("2026-12-10T20:00:00", 1800, "10"))
        link.close()
        given = {"place": SECOND, "account": ACCOUNT, "format": "some-tables", "tables": ASKED}
        with self.assertNoLogs("loader", "DEBUG"):
            kept = asyncio.run(self.plugin.read_play_history(given))
            none = asyncio.run(self.plugin.read_play_history({**given, "account": OTHER}))
        self.assertEqual(json.loads(kept["text"])["tables"], {"plays": [ROW]})
        self.assertEqual(none, {"ok": False, "reason": "missing"})

    def test_reads_a_file_picked_in_the_home(self):
        home = self.top / "home"
        self.main.decky.DECKY_PLUGIN_SETTINGS_DIR = str(self.top / "settings" / "QuickLayer")
        home.mkdir()
        (home / "play.json").write_text("{}")
        given = {"path": str(home / "play.json"), "endings": [".json"], "never": []}
        with unittest.mock.patch.object(self.main, "home", return_value=str(home)):
            answer = asyncio.run(self.plugin.read_chosen_play(given))
        self.assertEqual(answer, {"ok": True, "text": "{}"})

    def test_picks_no_file_among_the_plugins(self):
        folders = [self.data, self.top]
        self.assertEqual(self.main.plugins_folders(), folders)
        del self.main.decky.DECKY_PLUGIN_RUNTIME_DIR, self.main.decky.DECKY_PLUGIN_SETTINGS_DIR
        with unittest.mock.patch.object(self.main, "home", return_value="/home/deck"):
            kept = [Path("/home/deck/homebrew", name) for name in ("data", "settings")]
            self.assertEqual(self.main.plugins_folders(), kept)

    def test_answers_a_request_that_is_not_one(self):
        given = {"place": SECOND, "account": ACCOUNT, "format": "some-tables", "tables": ASKED}
        self.plant(SECOND, ACCOUNT)
        for more in [{"account": "../x"}, {"account": 7}, {"place": "x"}, {"tables": None}]:
            answer = asyncio.run(self.plugin.read_play_history({**given, **more}))
            self.assertEqual(answer, {"ok": False, "reason": "bad-request"}, more)
        for call in [self.plugin.read_play_history, self.plugin.read_chosen_play]:
            self.assertEqual(asyncio.run(call()), {"ok": False, "reason": "bad-request"})
        self.assertEqual(asyncio.run(self.plugin.find_play_history()), [])

    def test_reads_one_at_a_time_until_stopped(self):
        async def two():
            turn = reading.Turn()
            first = asyncio.create_task(turn.take(until_over))
            await asyncio.sleep(0)
            second = await turn.take(until_over)
            turn.stop()
            return await first, second, await turn.take(lambda _: "read")

        first, second, third = asyncio.run(two())
        self.assertEqual(first, {"ok": False, "reason": "stopped"})
        self.assertEqual(second, {"ok": False, "reason": "busy"})
        self.assertEqual(third, {"ok": True, "text": "read"})

    def test_ends_the_reading_of_a_call_given_up_on(self):
        ended = threading.Event()

        def read(turn):
            turn.stopped.wait(10)
            ended.set()
            return ""

        async def give_up():
            task = asyncio.create_task(reading.Turn().take(read))
            await asyncio.sleep(0.05)
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
            return await asyncio.to_thread(ended.wait, 5)

        self.assertTrue(asyncio.run(give_up()))

    def test_looks_in_the_home_when_the_loader_names_no_folder(self):
        del self.main.decky.DECKY_PLUGIN_RUNTIME_DIR
        with unittest.mock.patch.object(self.main, "home", return_value="/home/deck"):
            self.assertEqual(self.main.plugins_data(), Path("/home/deck/homebrew/data"))


if __name__ == "__main__":
    unittest.main()
