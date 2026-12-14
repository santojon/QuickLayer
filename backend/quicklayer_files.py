"""The plugin's files: its values as JSON, one file a name, in the folder the loader gives it; the
history's export and import, only inside the user's home folder; and the account's id, derived with
a secret of this install's."""

import hashlib
import hmac
import json
import os
import re
import secrets
import tempfile
from pathlib import Path
from typing import Any

# A folder, a slash and a key: `history/raw`, `settings/values`.
NAME = re.compile(r"^[a-z][a-z0-9-]{0,31}/[a-z][a-z0-9-]{0,31}$")
STEAM_ID = re.compile(r"^7656119\d{10}$")
FILE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 ._-]{0,127}\.(json|slvault)$")
# The largest history or backup file the import reads; both keep themselves far below it.
MAX_READ = 16 * 1024 * 1024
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


class Values:
    """The plugin's values under its folder."""

    def __init__(self, folder: str) -> None:
        self.folder = Path(folder)

    def _path(self, name: str) -> Path:
        if not NAME.match(name):
            raise ValueError(f"not a value's name: {name!r}")
        return self.folder.joinpath(*name.split("/")).with_suffix(".json")

    def read(self, name: str) -> Any:
        path = self._path(name)
        if not path.is_file():
            return None
        return json.loads(path.read_text(encoding="utf-8"))

    def write(self, name: str, value: Any) -> None:
        write_atomically(self._path(name), json.dumps(value, separators=(",", ":")))

    def remove(self, name: str) -> None:
        self._path(name).unlink(missing_ok=True)

    def account_id(self, steam_id: str) -> str:
        """32 hex characters that stay the same for one account on this install and lead nowhere
        else."""
        if not STEAM_ID.match(steam_id):
            raise ValueError("not a Steam account id")
        return hmac.new(self._secret(), steam_id.encode(), hashlib.sha256).hexdigest()[:32]

    def _secret(self) -> bytes:
        path = self.folder / "secret"
        if not path.is_file():
            write_atomically(path, secrets.token_hex(32))
        return path.read_text(encoding="utf-8").strip().encode()


def inside(home: str, path: str) -> Path:
    """The path, resolved, when it lies inside the home folder."""
    resolved = Path(path).expanduser().resolve()
    if not resolved.is_relative_to(Path(home).resolve()):
        raise PermissionError("outside the home folder")
    return resolved


def save_text(home: str, folder: str, name: str, text: str) -> str:
    """Saves the export in the folder picked under a name of its own; answers the name used."""
    if not FILE_NAME.match(name):
        raise ValueError(f"not a file name for the export: {name!r}")
    target = inside(home, folder) / name
    write_atomically(target, text)
    return target.name


def open_text(home: str, path: str) -> str:
    target = inside(home, path)
    if target.stat().st_size > MAX_READ:
        raise ValueError("the file is larger than any history")
    return target.read_text(encoding="utf-8")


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
    shown = sorted(
        (p for p in folder.iterdir() if not p.name.startswith(".")),
        key=lambda p: (not p.is_dir(), p.name.lower()),
    )
    top = folder == Path(home).resolve()
    return {
        "path": str(folder),
        "parent": None if top else str(folder.parent),
        "entries": [entry(p) for p in shown[:MAX_ENTRIES]],
        "truncated": len(shown) > MAX_ENTRIES,
    }
