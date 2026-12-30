"""The plugin's files: its values as JSON, one file a name, in the folder the loader gives it; the
history's export and import, only inside the user's home folder; and the account's id, derived with
a secret of this install's."""

import hashlib
import heapq
import hmac
import json
import os
import re
import secrets
import stat
import tempfile
from pathlib import Path
from typing import Any

# A folder, a slash and a key: `history/raw`, `settings/values`.
NAME = re.compile(r"^[a-z][a-z0-9-]{0,31}/[a-z][a-z0-9-]{0,31}$")
STEAM_ID = re.compile(r"^7656119\d{10}$")
FILE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 ._-]{0,127}\.(json|slvault)$")
# The largest history or backup file the import reads, and the largest value or export written;
# all of them keep themselves far below it.
MAX_READ = 16 * 1024 * 1024
OPENED = (".json", ".slvault")
# Files that hold a key of the user's or of this install's, never read as an import whoever asks:
# another plugin's cloud credential, kept beside its play history, and the account id's secret.
NEVER_READ = ("r2.json", "secret")
# The most entries a folder's listing gives the picker.
MAX_ENTRIES = 500


def write_atomically(path: Path, text: str) -> None:
    """Writes beside the file and moves the copy into place, so a reader sees the old file or the
    new one, never a part of it."""
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, temporary = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as out:
            out.write(text)
            out.flush()
            os.fsync(out.fileno())
        os.replace(temporary, path)
    except BaseException:
        Path(temporary).unlink(missing_ok=True)
        raise


def checked_size(text: str) -> str:
    if len(text.encode("utf-8")) > MAX_READ:
        raise ValueError("the text is larger than any history")
    return text


def read_bounded(path: Path) -> str:
    """A regular file's text, read only up to MAX_READ: a file that grows past it, or that is not
    a regular file once opened (a pipe, a device, a link put in its place), is refused."""
    handle = os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    with os.fdopen(handle, "rb") as source:
        if not stat.S_ISREG(os.fstat(source.fileno()).st_mode):
            raise ValueError("not a regular file")
        body = source.read(MAX_READ + 1)
    if len(body) > MAX_READ:
        raise ValueError("the file is larger than any history")
    return body.decode("utf-8")


def free_path(folder: Path, name: str) -> Path:
    """Claims the first of the name, then <stem>-2<ext> and on, that no file in the folder
    holds."""
    stem, extension = os.path.splitext(name)
    for candidate in [name, *(f"{stem}-{n}{extension}" for n in range(2, 100))]:
        path = folder / candidate
        try:
            os.close(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600))
        except FileExistsError:
            continue
        return path
    raise FileExistsError("no free name for the file")


class Values:
    """The plugin's values under its folder."""

    def __init__(self, folder: str) -> None:
        self.folder = Path(folder)

    def _path(self, name: str) -> Path:
        """The value's file, while it stays inside the folder once links are followed."""
        if not NAME.match(name):
            raise ValueError(f"not a value's name: {name!r}")
        path = self.folder.joinpath(*name.split("/")).with_suffix(".json")
        if not path.resolve().is_relative_to(self.folder.resolve()):
            raise PermissionError("outside the plugin's folder")
        return path

    def read(self, name: str) -> Any:
        path = self._path(name)
        if not path.is_file():
            return None
        return json.loads(read_bounded(path))

    def write(self, name: str, value: Any) -> None:
        text = checked_size(json.dumps(value, separators=(",", ":")))
        write_atomically(self._path(name), text)

    def remove(self, name: str) -> None:
        self._path(name).unlink(missing_ok=True)

    def account_id(self, steam_id: str) -> str:
        """32 hex characters that stay the same for one account on this install and lead nowhere
        else."""
        if not STEAM_ID.match(steam_id):
            raise ValueError("not a Steam account id")
        return hmac.new(self._secret(), steam_id.encode(), hashlib.sha256).hexdigest()[:32]

    def _secret(self) -> bytes:
        """The install's secret, made once: two first calls at the same time keep the same one."""
        path = self.folder / "secret"
        if not path.is_file():
            keep_first(path, secrets.token_hex(32))
        return path.read_text(encoding="utf-8").strip().encode()


def keep_first(path: Path, text: str) -> None:
    """Writes the file whole beside its place and links it there only while none is there yet."""
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, temporary = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as out:
            out.write(text)
            out.flush()
            os.fsync(out.fileno())
        os.link(temporary, path)
    except FileExistsError:
        pass
    finally:
        Path(temporary).unlink(missing_ok=True)


def inside(home: str, path: str) -> Path:
    """The path, resolved, when it lies inside the home folder."""
    resolved = Path(path).expanduser().resolve()
    if not resolved.is_relative_to(Path(home).resolve()):
        raise PermissionError("outside the home folder")
    return resolved


def names_secret(*paths: str | Path) -> bool:
    """Whether one of the paths, in a folder or in an archive, names a file never read."""
    return any(Path(path).name.lower() in NEVER_READ for path in paths)


def save_text(home: str, folder: str, name: str, text: str) -> str:
    """Saves the export in the folder picked under a name no file there holds, the one asked for
    or <stem>-2 and on, never over another file; answers the name used."""
    if not FILE_NAME.match(name):
        raise ValueError(f"not a file name for the export: {name!r}")
    place = inside(home, folder)
    if not place.is_dir():
        raise NotADirectoryError("not a folder")
    target = free_path(place, name)
    try:
        write_atomically(target, checked_size(text))
    except BaseException:
        target.unlink(missing_ok=True)
        raise
    return target.name


def open_text(home: str, path: str) -> str:
    """A history or backup file's text: a regular file inside the home folder with one of their
    endings, no larger than MAX_READ, and none of those never read."""
    target = inside(home, path)
    if names_secret(path, target):
        raise PermissionError("a file never read")
    if target.suffix.lower() not in OPENED:
        raise ValueError("not a history or backup file")
    return read_bounded(target)


def start_folder(home: str, path: str) -> str:
    """The folder a picker starts in: the one asked for while it is there, else the home. A `~`
    at its start is the home."""
    asked = home + path[1:] if path == "~" or path.startswith("~/") else path
    try:
        folder = inside(home, asked)
    except PermissionError:
        folder = None
    return str(folder if folder and folder.is_dir() else Path(home).resolve())


def entry(path: Path) -> dict[str, Any]:
    return {"name": path.name, "path": str(path), "folder": path.is_dir()}


def list_folder(home: str, path: str) -> dict[str, Any]:
    """A folder inside the home folder for the picker: its folders, then its files, by name,
    without the hidden ones."""
    folder = inside(home, path)
    # Only the first entries in order are kept while the folder is read, however many it holds.
    with os.scandir(folder) as found:
        visible = (e for e in found if not e.name.startswith("."))
        shown = heapq.nsmallest(
            MAX_ENTRIES + 1, visible, key=lambda e: (not e.is_dir(), e.name.lower())
        )
    top = folder == Path(home).resolve()
    return {
        "path": str(folder),
        "parent": None if top else str(folder.parent),
        "entries": [entry(Path(e.path)) for e in shown[:MAX_ENTRIES]],
        "truncated": len(shown) > MAX_ENTRIES,
    }
