"""QuickLayer's backend under Decky Loader: the plugin's files in the folder the loader gives it,
the history's export and import in the user's home folder, the update's download there, and the
play history other programs keep on the device. The compiled backend beside the plugin answers
each call; where it is missing or stops, the Python one here does."""

import asyncio
import functools
import os
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "backend"))

import decky  # noqa: E402
import quicklayer_bridge as bridge  # noqa: E402
import quicklayer_files as files  # noqa: E402
import quicklayer_play_chosen as play_chosen  # noqa: E402
import quicklayer_play_files as play_files  # noqa: E402
import quicklayer_reading as reading  # noqa: E402
import quicklayer_updates as updates  # noqa: E402

SETTINGS_VARIABLE = "DECKY_PLUGIN_SETTINGS_DIR"
DATA_VARIABLE = "DECKY_PLUGIN_RUNTIME_DIR"
LOG_VARIABLE = "DECKY_PLUGIN_LOG_DIR"
PLUGIN = Path(__file__).parent


def given_folder(variable: str) -> str:
    return os.environ.get(variable) or getattr(decky, variable, "")


@functools.cache
def values() -> files.Values:
    """Made at the first call: the loader names the plugin's folder by then."""
    return files.Values(
        given_folder(SETTINGS_VARIABLE) or os.path.expanduser("~/.config/quicklayer")
    )


def named(args: tuple, kwargs: dict[str, Any]) -> dict[str, Any]:
    """A call's named arguments: the loader hands them over as one positional dictionary or as
    keywords."""
    first = args[0] if args and isinstance(args[0], dict) else {}
    return {**first, **kwargs}


def home() -> str:
    return str(Path.home())


def plugins_data() -> Path:
    """The folder that holds each plugin's data: this plugin's is one of those in it."""
    own = given_folder(DATA_VARIABLE)
    return Path(own).parent if own else Path(home(), "homebrew", "data")


def plugins_folders() -> list[Path]:
    """The folders that hold every plugin's data and settings."""
    own = given_folder(SETTINGS_VARIABLE)
    settings = Path(own).parent if own else Path(home(), "homebrew", "settings")
    return [plugins_data(), settings]


def beta_wanted() -> bool:
    """The channel the panel's settings last saved; the stable one when they cannot be read."""
    try:
        saved = values().read("settings/values")
    except (OSError, ValueError):
        return False
    return isinstance(saved, dict) and saved.get("betaChannel") is True


def latest() -> dict[str, str] | None:
    return updates.latest(PLUGIN, beta_wanted())


def download(version: Any) -> dict[str, Any]:
    return updates.download(PLUGIN, home(), version, beta_wanted())


def program_env() -> dict[str, str]:
    """The standard's variables for the compiled backend, with the folders the loader gives."""
    settings = str(values().folder)
    runtime = given_folder(DATA_VARIABLE) or settings
    return {
        **os.environ,
        "HOME": home(),
        "SHPS_PLUGIN_ID": "quicklayer",
        "SHPS_PLUGIN_DIR": str(PLUGIN),
        "SHPS_PLUGIN_SETTINGS_DIR": settings,
        "SHPS_PLUGIN_RUNTIME_DIR": runtime,
        "SHPS_PLUGIN_LOG_DIR": given_folder(LOG_VARIABLE) or runtime,
        "QUICKLAYER_PLUGINS_DATA": str(plugins_data()),
        "QUICKLAYER_PLUGINS_SETTINGS": str(plugins_folders()[1]),
    }


class Plugin:
    readings = reading.Turn()
    program = bridge.Bridge()

    async def ask(self, method: str, given: dict[str, Any], python: Callable) -> Any:
        """The compiled backend's answer, or, when it is not there, the Python one's."""
        try:
            return await self.program.call(method, given)
        except bridge.Gone:
            return await asyncio.to_thread(python, given)

    async def ask_reading(self, method: str, given: dict[str, Any], python: Callable) -> Any:
        try:
            return await self.program.call(method, given)
        except bridge.Gone:
            return await self.readings.take(functools.partial(python, given))

    async def read_value(self, *args: Any, **kwargs: Any) -> Any:
        return await self.ask("read_value", named(args, kwargs), lambda g: values().read(g["name"]))

    async def write_value(self, *args: Any, **kwargs: Any) -> None:
        def write(given: dict[str, Any]) -> None:
            values().write(given["name"], given["value"])

        await self.ask("write_value", named(args, kwargs), write)

    async def remove_value(self, *args: Any, **kwargs: Any) -> None:
        await self.ask("remove_value", named(args, kwargs), lambda g: values().remove(g["name"]))

    async def account_id(self, *args: Any, **kwargs: Any) -> str:
        def account(given: dict[str, Any]) -> str:
            return values().account_id(given["steam_id"])

        return await self.ask("account_id", named(args, kwargs), account)

    async def start_folder(self, *args: Any, **kwargs: Any) -> str:
        def start(given: dict[str, Any]) -> str:
            return files.start_folder(home(), given["path"])

        return await self.ask("start_folder", named(args, kwargs), start)

    async def list_folder(self, *args: Any, **kwargs: Any) -> dict[str, Any]:
        def listed(given: dict[str, Any]) -> dict[str, Any]:
            return files.list_folder(home(), given["path"])

        return await self.ask("list_folder", named(args, kwargs), listed)

    async def save_text(self, *args: Any, **kwargs: Any) -> str:
        def save(given: dict[str, Any]) -> str:
            return files.save_text(home(), given["folder"], given["name"], given["text"])

        return await self.ask("save_text", named(args, kwargs), save)

    async def open_text(self, *args: Any, **kwargs: Any) -> str:
        def opened(given: dict[str, Any]) -> str:
            return files.open_text(home(), given["path"])

        return await self.ask("open_text", named(args, kwargs), opened)

    async def find_play_history(self, *args: Any, **kwargs: Any) -> list[dict[str, Any]]:
        def found(given: dict[str, Any]) -> list[dict[str, Any]]:
            return play_files.found_at(plugins_data(), given.get("place"))

        return await self.ask("find_play_history", named(args, kwargs), found)

    async def read_play_history(self, *args: Any, **kwargs: Any) -> dict[str, Any]:
        def read(given: dict[str, Any], under_way: reading.Reading) -> str:
            return play_files.read_kept(plugins_data(), values().folder, given, under_way)

        return await self.ask_reading("read_play_history", named(args, kwargs), read)

    async def read_chosen_play(self, *args: Any, **kwargs: Any) -> dict[str, Any]:
        def read(given: dict[str, Any], under_way: reading.Reading) -> str:
            place = (home(), plugins_folders(), values().folder)
            return play_chosen.read_chosen(*place, given, under_way)

        return await self.ask_reading("read_chosen_play", named(args, kwargs), read)

    async def stop_play_reading(self, *args: Any, **kwargs: Any) -> None:
        self.readings.stop()
        await self.ask("stop_play_reading", {}, lambda _: None)

    async def latest_release(self, *args: Any, **kwargs: Any) -> dict[str, str] | None:
        return await self.ask("latest_release", {}, lambda _: latest())

    async def download_release(self, *args: Any, **kwargs: Any) -> dict[str, Any]:
        def downloaded(given: dict[str, Any]) -> dict[str, Any]:
            return download(given.get("version"))

        return await self.ask("download_release", named(args, kwargs), downloaded)

    async def _main(self) -> None:
        found = bridge.program(PLUGIN)
        if found and await self.program.start(found, program_env()):
            decky.logger.info(f"QuickLayer backend program started; values in {values().folder}")
            return
        decky.logger.info(f"QuickLayer backend loaded; values in {values().folder}")
        await asyncio.to_thread(play_files.clear_copies, values().folder)

    async def _unload(self) -> None:
        self.readings.stop()
        await self.program.stop()
        decky.logger.info("QuickLayer backend unloaded")
