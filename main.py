import os
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "backend"))

import decky  # noqa: E402
import quicklayer_bridge as bridge  # noqa: E402

PLUGIN = Path(__file__).parent


def given_folder(variable: str) -> str:
    return os.environ.get(variable) or getattr(decky, variable, "")


def program_env() -> dict[str, str]:
    """The standard's variables for the program."""
    home = Path.home()
    settings = given_folder("DECKY_PLUGIN_SETTINGS_DIR")
    runtime = given_folder("DECKY_PLUGIN_RUNTIME_DIR")
    plugins_data = Path(runtime).parent if runtime else home / "homebrew" / "data"
    plugins_settings = Path(settings).parent if settings else home / "homebrew" / "settings"
    settings = settings or str(home / ".config" / "quicklayer")
    runtime = runtime or settings
    return {
        **os.environ,
        "HOME": str(home),
        "SHPS_PLUGIN_ID": "quicklayer",
        "SHPS_PLUGIN_DIR": str(PLUGIN),
        "SHPS_PLUGIN_SETTINGS_DIR": settings,
        "SHPS_PLUGIN_RUNTIME_DIR": runtime,
        "SHPS_PLUGIN_LOG_DIR": given_folder("DECKY_PLUGIN_LOG_DIR") or runtime,
        "QUICKLAYER_PLUGINS_DATA": str(plugins_data),
        "QUICKLAYER_PLUGINS_SETTINGS": str(plugins_settings),
    }


def forwarded(method: str) -> Callable:
    async def call(self: "Plugin", *args: Any, **kwargs: Any) -> Any:
        # The loader hands the named arguments over as one dictionary or as keywords.
        given = args[0] if args and isinstance(args[0], dict) else {}
        return await self.backend.call(method, {**given, **kwargs})

    return call


class Plugin:
    backend = bridge.Bridge()

    read_value = forwarded("read_value")
    write_value = forwarded("write_value")
    remove_value = forwarded("remove_value")
    is_value_damaged = forwarded("is_value_damaged")
    set_value_aside = forwarded("set_value_aside")
    account_id = forwarded("account_id")
    start_folder = forwarded("start_folder")
    list_folder = forwarded("list_folder")
    save_text = forwarded("save_text")
    open_text = forwarded("open_text")
    find_play_history = forwarded("find_play_history")
    read_play_history = forwarded("read_play_history")
    read_chosen_play = forwarded("read_chosen_play")
    stop_play_reading = forwarded("stop_play_reading")
    latest_release = forwarded("latest_release")
    download_release = forwarded("download_release")
    game_progress_status = forwarded("game_progress_status")
    game_progress_refresh = forwarded("game_progress_refresh")
    game_progress_saves = forwarded("game_progress_saves")
    game_progress_session_start = forwarded("game_progress_session_start")
    game_progress_session_check = forwarded("game_progress_session_check")
    game_progress_session_end = forwarded("game_progress_session_end")
    game_progress_clear = forwarded("game_progress_clear")

    async def backend_status(self, *args: Any, **kwargs: Any) -> str:
        return self.backend.status()

    async def start_backend(self, *args: Any, **kwargs: Any) -> str:
        return await self.backend.start_again()

    async def _main(self) -> None:
        has_started = await self.backend.start(bridge.program_path(PLUGIN), program_env())
        decky.logger.info("QuickLayer backend: %s", self.backend.status())
        if not has_started:
            decky.logger.error("QuickLayer's program did not start")

    async def _unload(self) -> None:
        await self.backend.stop()
        decky.logger.info("QuickLayer backend unloaded")
