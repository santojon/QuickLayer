"""A play history file the user picked for the import: another program's export, its database, or
an archive that packs the database. Only read, and only inside the home folder."""

import io
import json
import os
import stat
import struct
import zipfile
import zlib
from pathlib import Path
from typing import Any, BinaryIO

import quicklayer_files as files
import quicklayer_play_files as play_files
import quicklayer_play_tables as play_tables
from quicklayer_reading import Reading, Refused

MAX_EXPORT = files.MAX_READ
MAX_MANIFEST = 1024 * 1024
# An archive may carry pictures too, which are never read.
MAX_ARCHIVE = 512 * 1024 * 1024
MAX_ENTRIES = 10_000
MAX_LISTING = 2 * 1024 * 1024
# The dates and sizes an entry may add take some tens of bytes. zipfile reads them in one go, with
# no way to stop it, so more is refused before.
MAX_EXTRA = 256

# An archive ends in a record of 22 bytes and a comment, which tells the size of the listing just
# before it; one for larger archives, told by a locator of 20 bytes between the two, would stand
# in for it.
END, END_SIZE = b"PK\x05\x06", 22
LARGER, LARGER_SIZE = b"PK\x06\x07", 20
MAX_COMMENT = 0xFFFF
TAIL = LARGER_SIZE + END_SIZE + MAX_COMMENT
# An entry of the listing: 46 bytes, the sizes of the three texts that follow among them.
ENTRY, ENTRY_SIZE = b"PK\x01\x02", 46
# How the programs pack an entry: as it is, or deflated.
PACKED = (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
BROKEN = (zipfile.BadZipFile, zlib.error, EOFError, RuntimeError, ValueError)


def listing_of(source: BinaryIO) -> bytes:
    """An archive's listing, as it is in the file; refused by its size before it is read."""
    size = os.fstat(source.fileno()).st_size
    start = max(0, size - TAIL)
    source.seek(start)
    tail = source.read(TAIL)
    at = tail.rfind(END)
    if at < 0 or len(tail) - at < END_SIZE:
        raise Refused("damaged")
    length, comment = struct.unpack_from("<L4xH", tail, at + 12)
    # Some versions of zipfile take what comes after the end, and see a record the tail cuts.
    if len(tail) - at != END_SIZE + comment:
        raise Refused("damaged")
    larger = tail[:at][-LARGER_SIZE:].startswith(LARGER)
    if larger or length > MAX_LISTING or size > MAX_ARCHIVE:
        raise Refused("too-large")
    source.seek(max(0, start + at - length))
    return source.read(length)


def check_listing(source: BinaryIO, reading: Reading) -> None:
    """Refuses an archive of too many entries, counted before zipfile makes an object of each."""
    listing = listing_of(source)
    at = count = 0
    while at < len(listing):
        reading.check()
        count += 1
        if count > MAX_ENTRIES:
            raise Refused("too-large")
        if not listing.startswith(ENTRY, at) or len(listing) - at < ENTRY_SIZE:
            raise Refused("damaged")
        name, extra, comment = struct.unpack_from("<3H", listing, at + 28)
        if extra > MAX_EXTRA:
            raise Refused("too-large")
        at += ENTRY_SIZE + name + extra + comment


def leaves(entry: zipfile.ZipInfo) -> bool:
    """Whether an entry is a link or names a place outside the archive's own folder."""
    name = entry.orig_filename
    if "\\" in name or "\0" in name or name.startswith("/"):
        return True
    return ".." in name.split("/") or stat.S_ISLNK(entry.external_attr >> 16)


def check_entries(entries: list[zipfile.ZipInfo]) -> None:
    if any(map(leaves, entries)) or len({e.filename for e in entries}) < len(entries):
        raise Refused("unsafe")


def take(archive: zipfile.ZipFile, name: str, target: Any, limit: int, reading: Reading) -> None:
    """Copies one entry out, up to `limit` bytes whatever size it is said to have."""
    if name not in archive.namelist():
        raise Refused("not-this-source")
    if archive.getinfo(name).compress_type not in PACKED:
        raise Refused("damaged")
    with archive.open(name) as source:
        reading.pour(source, target, limit)


def unpack(source: BinaryIO, names: tuple[str, str], copy: Path, reading: Reading) -> Any:
    """Copies the archive's database out and gives its manifest, by the names of the two."""
    manifest = io.BytesIO()
    try:
        with zipfile.ZipFile(source) as archive, open(copy, "wb") as target:
            reading.check()
            check_entries(archive.infolist())
            take(archive, names[0], manifest, MAX_MANIFEST, reading)
            take(archive, names[1], target, play_files.MAX_DATABASE, reading)
        return json.loads(manifest.getvalue())
    except BROKEN:
        raise Refused("damaged") from None


def check_names(given: dict[str, Any], *paths: str | Path) -> None:
    """Refuses the names never read, to which the caller only adds."""
    added = {Path(path).name.lower() for path in paths} & set(given["never"])
    if files.names_secret(*paths) or added:
        raise Refused("not-this-source")


def read_archive(
    folder: int, name: str, scratch: Path, given: dict[str, Any], reading: Reading
) -> str:
    wanted = play_tables.checked(given["tables"])
    names = (given["archive"]["manifest"], given["archive"]["database"])
    check_names(given, *names)
    with (
        play_files.regular_file(folder, name) as source,
        play_files.copies_in(scratch) as copies,
    ):
        check_listing(source, reading)
        copy = copies / "copy.db"
        manifest = unpack(source, names, copy, reading)
        tables = play_tables.tables_in(copy, wanted, reading)
    return play_files.as_text(
        {"format": str(given["format"]), "manifest": manifest, "tables": tables}
    )


def read_picked_database(
    folder: int, name: str, scratch: Path, given: dict[str, Any], reading: Reading
) -> str:
    return play_files.as_text(play_files.read_database(folder, name, scratch, given, reading))


def read_export(folder: int, name: str, _scratch: Path, _given: Any, reading: Reading) -> str:
    export = io.BytesIO()
    with play_files.regular_file(folder, name) as source:
        reading.pour(source, export, MAX_EXPORT)
    try:
        return export.getvalue().decode("utf-8")
    except UnicodeDecodeError:
        raise Refused("damaged") from None


READERS = {".json": read_export, ".db": read_picked_database, ".zip": read_archive}


def check_place(target: Path, plugins: list[Path]) -> None:
    """Refuses a file in the folders the loader keeps the plugins' data and settings in: play
    history is read there only at the places known."""
    if any(target.is_relative_to(folder.resolve()) for folder in plugins):
        raise Refused("unreadable")


def check_ending(target: Path, given: dict[str, Any]) -> None:
    if target.suffix.lower() not in READERS.keys() & set(given["endings"]):
        raise Refused("not-this-source")


def read_chosen(
    home: str, plugins: list[Path], scratch: Path, given: dict[str, Any], reading: Reading
) -> str:
    """The text of the file picked. The path is resolved and checked, then opened from the home
    folder with no link followed, so what is read is what was checked."""
    target = files.inside(home, given["path"])
    check_place(target, plugins)
    check_names(given, given["path"], target)
    check_ending(target, given)
    top = Path(home).resolve()
    read = READERS[target.suffix.lower()]
    with play_files.folder_in(top, list(target.parent.relative_to(top).parts)) as folder:
        return read(folder, target.name, scratch, given, reading)
