"""The tables of a copied database, as the rows the import asks for. Only a table and a column
asked for by name are read, and only while the database has them."""

import contextlib
import math
import re
from pathlib import Path
from typing import Any

from quicklayer_reading import Reading, Refused

NAME = re.compile(r"[a-z][a-z0-9_]{0,63}")
MAX_TABLES = 16
# More sessions than an import takes.
MAX_ROWS = 50_000
MAX_CELL = 64 * 1024
MAX_TEXT = 16 * 1024 * 1024
# How many of SQLite's instructions go by between two looks at the reading's end.
INSTRUCTIONS = 10_000

Tables = dict[str, list[str]]


def is_table(name: Any, columns: Any) -> bool:
    if not isinstance(columns, list) or not columns:
        return False
    return all(isinstance(part, str) and NAME.fullmatch(part) for part in [name, *columns])


def checked(tables: Any) -> Tables:
    if not isinstance(tables, dict) or not 0 < len(tables) <= MAX_TABLES:
        raise ValueError("not a list of tables")
    if not all(is_table(name, columns) for name, columns in tables.items()):
        raise ValueError("not a table's name and its columns")
    return tables


def cell(value: Any) -> Any:
    """A text, a number or nothing: what else a cell may hold has no place in JSON."""
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    return value if isinstance(value, (str, int)) else None


class Database:
    """A copy opened to be read."""

    def __init__(self, link: Any, reading: Reading) -> None:
        self.link = link
        self.reading = reading
        self.room = MAX_TEXT

    def columns(self, table: str, wanted: list[str]) -> list[str]:
        """The columns asked for that the table has; none where there is no such table, or where a
        view or a virtual table, which run what the file says, has its name."""
        kept = "SELECT 1 FROM sqlite_master WHERE name = ? AND sql LIKE 'CREATE TABLE%'"
        if not self.link.execute(kept, (table,)).fetchone():
            return []
        listed = self.link.execute("SELECT name FROM pragma_table_info(?)", (table,))
        has = {name for (name,) in listed}
        return [name for name in wanted if name in has]

    def row(self, columns: list[str], values: tuple) -> dict[str, Any]:
        self.reading.check()
        self.room -= sum(len(value) for value in values if isinstance(value, str))
        if self.room < 0:
            raise Refused("too-large")
        return dict(zip(columns, map(cell, values), strict=True))

    def rows(self, table: str, columns: list[str]) -> list[dict[str, Any]]:
        names = ", ".join(f'"{column}"' for column in columns)
        found = self.link.execute(f'SELECT {names} FROM "{table}" LIMIT {MAX_ROWS + 1}')
        rows = [self.row(columns, values) for values in found]
        if len(rows) > MAX_ROWS:
            raise Refused("too-many")
        return rows

    def read(self, wanted: Tables) -> dict[str, list[dict[str, Any]]]:
        had = {table: self.columns(table, columns) for table, columns in wanted.items()}
        return {table: self.rows(table, columns) for table, columns in had.items() if columns}


def opened(sqlite: Any, path: Path, reading: Reading) -> Any:
    # Read only, but never as immutable: SQLite would then pass over the -wal.
    link = sqlite.connect(f"{path.as_uri()}?mode=ro", uri=True, isolation_level=None)
    link.text_factory = lambda raw: raw.decode("utf-8", "replace")
    link.setlimit(sqlite.SQLITE_LIMIT_LENGTH, MAX_CELL)
    # What SQLite advises for a file nobody vouches for.
    for guard in ("trusted_schema = OFF", "cell_size_check = ON", "mmap_size = 0"):
        link.execute(f"PRAGMA {guard}")
    link.set_progress_handler(reading.over, INSTRUCTIONS)
    return link


def reason(sqlite: Any, error: Exception) -> str:
    """Why SQLite gave up, from its own code."""
    code = getattr(error, "sqlite_errorcode", 0) & 0xFF
    return "too-large" if code == sqlite.SQLITE_TOOBIG else "damaged"


def tables_in(path: Path, wanted: Tables, reading: Reading) -> dict[str, list[dict[str, Any]]]:
    """Every table asked for that the database has, with the columns it has of those asked for."""
    # Imported only here: where Python comes without it, this reading alone is refused.
    try:
        import sqlite3
    except ImportError:
        raise Refused("unsupported") from None
    try:
        with contextlib.closing(opened(sqlite3, path, reading)) as link:
            return Database(link, reading).read(wanted)
    except sqlite3.Error as error:
        reading.check()
        raise Refused(reason(sqlite3, error)) from None
