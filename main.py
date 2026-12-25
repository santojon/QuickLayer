"""QuickLayer's backend under Decky Loader: the plugin's files in the folder the loader gives it,
the history's export and import in the user's home folder, and the update's download there."""

import asyncio
import functools
import os
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "backend"))

import decky  # noqa: E402
import quicklayer_files as files  # noqa: E402
import quicklayer_updates as updates  # noqa: E402

SETTINGS_VARIABLE = "DECKY_PLUGIN_SETTINGS_DIR"


@functools.cache
def values() -> files.Values:
    """Made at the first call: the loader names the plugin's folder by then."""
    named_folder = os.environ.get(SETTINGS_VARIABLE) or getattr(decky, SETTINGS_VARIABLE, "")
    return files.Values(named_folder or os.path.expanduser("~/.config/quicklayer"))


def named(args: tuple, kwargs: dict[str, Any]) -> dict[str, Any]:
    """A call's named arguments: the loader hands them over as one positional dictionary or as
    keywords."""
    first = args[0] if args and isinstance(args[0], dict) else {}
    return {**first, **kwargs}


def home() -> str:
    return str(Path.home())


def beta_wanted() -> bool:
    """The channel the panel's settings last saved; the stable one when they cannot be read."""
    try:
        saved = values().read("settings/values")
    except (OSError, ValueError):
        return False
    return isinstance(saved, dict) and saved.get("betaChannel") is True


def latest() -> dict[str, str] | None:
    return updates.latest(Path(__file__).parent, beta_wanted())


def download(version: Any) -> dict[str, Any]:
    return updates.download(Path(__file__).parent, home(), version, beta_wanted())


class Plugin:
    async def read_value(self, *args: Any, **kwargs: Any) -> Any:
        return await asyncio.to_thread(values().read, named(args, kwargs)["name"])

    async def write_value(self, *args: Any, **kwargs: Any) -> None:
        given = named(args, kwargs)
        await asyncio.to_thread(values().write, given["name"], given["value"])

    async def remove_value(self, *args: Any, **kwargs: Any) -> None:
        await asyncio.to_thread(values().remove, named(args, kwargs)["name"])

    async def account_id(self, *args: Any, **kwargs: Any) -> str:
        return await asyncio.to_thread(values().account_id, named(args, kwargs)["steam_id"])

    async def start_folder(self, *args: Any, **kwargs: Any) -> str:
        return files.start_folder(home(), named(args, kwargs)["path"])

    async def list_folder(self, *args: Any, **kwargs: Any) -> dict[str, Any]:
        return await asyncio.to_thread(files.list_folder, home(), named(args, kwargs)["path"])

    async def save_text(self, *args: Any, **kwargs: Any) -> str:
        given = named(args, kwargs)
        return await asyncio.to_thread(
            files.save_text, home(), given["folder"], given["name"], given["text"]
        )

    async def open_text(self, *args: Any, **kwargs: Any) -> str:
        return await asyncio.to_thread(files.open_text, home(), named(args, kwargs)["path"])

    async def latest_release(self, *args: Any, **kwargs: Any) -> dict[str, str] | None:
        return await asyncio.to_thread(latest)

    async def download_release(self, *args: Any, **kwargs: Any) -> dict[str, Any]:
        return await asyncio.to_thread(download, named(args, kwargs).get("version"))

    async def _main(self) -> None:
        decky.logger.info(f"QuickLayer backend loaded; values in {values().folder}")

    async def _unload(self) -> None:
        decky.logger.info("QuickLayer backend unloaded")
