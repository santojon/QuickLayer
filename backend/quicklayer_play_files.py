"""The play history other programs keep on this device, for the user's import: where each account's
database is, told without opening any, and one database read from a copy of ours. Nothing is made
or changed in the other program's folder."""

import contextlib
import datetime
import json
import os
import re
import shutil
import stat
import tempfile
from collections.abc import Iterator
from itertools import islice
from pathlib import Path
from typing import Any

import quicklayer_play_tables as play_tables
from quicklayer_reading import Reading, Refused

# The only places looked in, from the folder the loader keeps the plugins' data in; `{account}`
# is a folder named by the account's number.
PLACES = (
    "Decky-Metadata/playtime/users/{account}/playtime.db",
    "SDH-PlayTime/users/{account}/storage.db",
)
ACCOUNT = re.compile(r"7656119[0-9]{10}")
# The database, and the two files that hold what was written to it last.
SIDES = ("", "-wal", "-shm")
# The most names read in a folder that holds one folder per account.
MAX_NAMES = 1000
# Far more than years of play take; for the database and for each file beside it.
MAX_DATABASE = 64 * 1024 * 1024
COPIES = "play-history-"
# Copies taken before a database that keeps changing is left for later.
TRIES = 3

FOLDER = os.O_RDONLY | os.O_DIRECTORY


def parts_of(place: str) -> tuple[list[str], str]:
    """The folders down to the accounts' ones, and the database's name in each."""
    if place not in PLACES:
        raise ValueError("not a place play history is kept in")
    folders, name = place.split("/{account}/")
    return folders.split("/"), name


@contextlib.contextmanager
def folder_in(top: Path, parts: list[str]) -> Iterator[int]:
    """The descriptor of a folder below `top`, opened part by part: a link on the way is refused,
    so nothing outside is reached."""
    handle = os.open(top, FOLDER)
    try:
        for part in parts:
            inner = os.open(part, FOLDER | os.O_NOFOLLOW, dir_fd=handle)
            os.close(handle)
            handle = inner
        yield handle
    finally:
        os.close(handle)


def look(folder: int, name: str) -> os.stat_result | None:
    """What a regular file of the folder is; None for a link, another kind or none at all."""
    try:
        found = os.stat(name, dir_fd=folder, follow_symlinks=False)
    except FileNotFoundError:
        return None
    return found if stat.S_ISREG(found.st_mode) else None


def database_in(folder: int, name: str) -> dict[str, int] | None:
    """A database's size and last change, those of the files beside it counted."""
    if look(folder, name) is None:
        return None
    sides = [found for end in SIDES if (found := look(folder, name + end))]
    return {
        "size": sum(found.st_size for found in sides),
        "modified": max(found.st_mtime_ns for found in sides) // 1_000_000,
    }


def account_in(users: int, account: str, name: str) -> dict[str, Any] | None:
    try:
        folder = os.open(account, FOLDER | os.O_NOFOLLOW, dir_fd=users)
    except OSError:
        return None
    try:
        kept = database_in(folder, name)
    except OSError:
        return None
    finally:
        os.close(folder)
    return {"account": account, **kept} if kept else None


def found_at(data: Path, place: str) -> list[dict[str, Any]]:
    """The accounts with a database in one place: the account's number, the size in bytes and the
    last change in milliseconds."""
    if place not in PLACES:
        return []
    folders, name = parts_of(place)
    try:
        with folder_in(data, folders) as users, os.scandir(users) as names:
            accounts = [e.name for e in islice(names, MAX_NAMES) if ACCOUNT.fullmatch(e.name)]
            kept = [account_in(users, account, name) for account in sorted(accounts)]
    except OSError:
        return []
    return [found for found in kept if found]


def clear_copies(scratch: Path) -> None:
    """Removes the copies a reading cut short left, by a power loss for one."""
    for left in scratch.glob(f"{COPIES}*"):
        shutil.rmtree(left, ignore_errors=True)


@contextlib.contextmanager
def copies_in(scratch: Path) -> Iterator[Path]:
    """A folder of our own for one reading's copies, gone with it."""
    scratch.mkdir(parents=True, exist_ok=True)
    clear_copies(scratch)
    with tempfile.TemporaryDirectory(dir=scratch, prefix=COPIES) as folder:
        yield Path(folder)


@contextlib.contextmanager
def regular_file(folder: int, name: str) -> Iterator[Any]:
    """A file of the folder opened to be read; a link, a pipe or a device is refused."""
    handle = os.open(name, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW, dir_fd=folder)
    if not stat.S_ISREG(os.fstat(handle).st_mode):
        os.close(handle)
        raise Refused("unreadable")
    with os.fdopen(handle, "rb") as source:
        yield source


def marks(folder: int, name: str) -> list[tuple | None]:
    """What tells whether the database changed. The -shm is left out: a program that only reads
    changes it too, and SQLite makes it again from the -wal."""
    found = [look(folder, name + end) for end in SIDES if end != "-shm"]
    return [kept and (kept.st_ino, kept.st_size, kept.st_mtime_ns) for kept in found]


def has_journal(folder: int, name: str) -> bool:
    """Whether a journal lies beside a database that keeps no -wal: a change is under way, or was
    cut and left its pages partly the old ones and partly the new. SQLite may also be told to keep
    the journal once done, which is not told apart, so no later try is promised to go better."""
    journal = look(folder, f"{name}-journal")
    return journal is not None and journal.st_size > 0


def copy_sides(folder: int, name: str, copy: Path, reading: Reading) -> None:
    for end in SIDES:
        found = look(folder, name + end)
        if found is None:
            continue
        if found.st_size > MAX_DATABASE:
            raise Refused("too-large")
        with regular_file(folder, name + end) as source, open(f"{copy}{end}", "wb") as target:
            reading.pour(source, target, MAX_DATABASE)


def copied_whole(folder: int, name: str, copy: Path, reading: Reading) -> bool:
    """Copies the database with the files beside it; false when one changed meanwhile."""
    before = marks(folder, name)
    if before[0] is None:
        raise Refused("missing")
    try:
        copy_sides(folder, name, copy, reading)
    except FileNotFoundError:
        return False
    if marks(folder, name) != before:
        return False
    if has_journal(folder, name):
        raise Refused("unsettled")
    return True


def copy_database(folder: int, name: str, copies: Path, reading: Reading) -> Path:
    for number in range(TRIES):
        place = copies / str(number)
        place.mkdir()
        if copied_whole(folder, name, place / "copy.db", reading):
            return place / "copy.db"
        shutil.rmtree(place)
    raise Refused("in-use")


def as_text(document: dict[str, Any]) -> str:
    """The document as JSON; what a manifest holds that JSON or UTF-8 cannot is a damage."""
    try:
        text = json.dumps(document, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        text.encode("utf-8")
    except (RecursionError, ValueError):
        raise Refused("damaged") from None
    if len(text) > play_tables.MAX_TEXT:
        raise Refused("too-large")
    return text


def account_folder(account: Any) -> str:
    if not isinstance(account, str) or not ACCOUNT.fullmatch(account):
        raise ValueError("not an account's number")
    return account


def read_database(
    folder: int, name: str, scratch: Path, given: dict[str, Any], reading: Reading
) -> dict[str, Any]:
    """The tables and columns asked for of one database, and when it was copied."""
    wanted = play_tables.checked(given["tables"])
    with copies_in(scratch) as copies:
        copy = copy_database(folder, name, copies, reading)
        copied_at = datetime.datetime.now(datetime.UTC).isoformat(timespec="seconds")
        tables = play_tables.tables_in(copy, wanted, reading)
    return {
        "format": str(given["format"]),
        "copied_at": copied_at.replace("+00:00", "Z"),
        "tables": tables,
    }


def read_kept(data: Path, scratch: Path, given: dict[str, Any], reading: Reading) -> str:
    """One account's database as the text the import takes, with the account's number."""
    folders, name = parts_of(given["place"])
    account = account_folder(given["account"])
    with folder_in(data, [*folders, account]) as folder:
        document = read_database(folder, name, scratch, given, reading)
    return as_text({**document, "account": account})
