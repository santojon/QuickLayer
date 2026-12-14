"""The update check: QuickLayer's releases on GitHub, asked over HTTPS only when the user's check is
on, for a version newer than the one installed. Nothing is downloaded."""

import json
import os
import re
import ssl
import urllib.request
from pathlib import Path
from typing import Any

RELEASES = "https://api.github.com/repos/santojon/QuickLayer/releases"
PAGE = "https://github.com/santojon/QuickLayer/releases/tag/"
# A slow or silent network ends the check; the next one asks again.
ASK_SECONDS = 5
# Thirty releases' notes stay far below this.
MAX_BODY = 1024 * 1024
MAX_NOTES = 2000

# The loader's Python may not find the system's certificates by itself; the system's bundle is
# added to the default ones, and verification stays on either way.
CA_BUNDLES = ("/etc/ssl/certs/ca-certificates.crt", "/etc/ssl/cert.pem")

VERSION = re.compile(r"v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?")


def pre_rank(pre: str | None) -> tuple:
    """A version without a pre-release ranks above any with one; numeric parts below the others."""
    if pre is None:
        return (1,)
    return (0, tuple((0, int(p), "") if p.isdigit() else (1, 0, p) for p in pre.split(".")))


def rank(text: Any) -> tuple | None:
    """A SemVer version's precedence, as a tuple that compares the same way; None otherwise."""
    found = VERSION.fullmatch(text.strip()) if isinstance(text, str) else None
    if not found:
        return None
    major, minor, patch, pre = found.groups()
    return (int(major), int(minor), int(patch), pre_rank(pre))


def installed(folder: Path) -> str:
    """The plugin's version, from the package.json beside main.py; "" when it cannot be read."""
    try:
        version = json.loads((folder / "package.json").read_text(encoding="utf-8")).get("version")
    except (OSError, ValueError, AttributeError):
        return ""
    return version if isinstance(version, str) else ""


def offered(release: Any, beta: bool) -> bool:
    """A published release, a pre-release only on the beta channel, with a version as its tag."""
    if not isinstance(release, dict) or release.get("draft"):
        return False
    return (beta or not release.get("prerelease")) and rank(release.get("tag_name")) is not None


def newest(releases: Any, beta: bool) -> dict | None:
    """The highest version among the releases offered."""
    shown = [r for r in releases if offered(r, beta)] if isinstance(releases, list) else []
    return max(shown, key=lambda r: rank(r["tag_name"]), default=None)


def found(release: dict | None, current: str) -> dict[str, str] | None:
    """The release as the panel shows it, while it is newer than the installed version."""
    mine = rank(current)
    if release is None or mine is None or rank(release["tag_name"]) <= mine:
        return None
    tag = release["tag_name"]
    notes = release.get("body") if isinstance(release.get("body"), str) else ""
    return {"version": tag.lstrip("v"), "notes": notes[:MAX_NOTES], "page": PAGE + tag}


def tls_context(bundles: tuple[str, ...] = CA_BUNDLES) -> ssl.SSLContext:
    """A verified context: the defaults, with the first of the system's bundles that exists."""
    context = ssl.create_default_context()
    bundle = next((path for path in bundles if os.path.isfile(path)), None)
    if bundle:
        try:
            context.load_verify_locations(cafile=bundle)
        except (OSError, ssl.SSLError):
            pass
    return context


class Unmoved(urllib.request.HTTPRedirectHandler):
    """Follows no redirect: the answer comes from the address asked, or the check fails."""

    def redirect_request(self, *args: Any, **kwargs: Any) -> None:
        return None


def ask() -> Any:
    """The last thirty releases, as GitHub lists them."""
    request = urllib.request.Request(
        f"{RELEASES}?per_page=30",
        headers={"Accept": "application/vnd.github+json", "User-Agent": "QuickLayer"},
    )
    verified = urllib.request.HTTPSHandler(context=tls_context())
    opener = urllib.request.build_opener(verified, Unmoved)
    with opener.open(request, timeout=ASK_SECONDS) as response:
        body = response.read(MAX_BODY + 1)
    if len(body) > MAX_BODY:
        raise ValueError("the releases' answer is larger than any list of releases")
    return json.loads(body)


def latest(folder: Path, beta: bool) -> dict[str, str] | None:
    """The newest release above the installed version, or None."""
    return found(newest(ask(), beta), installed(folder))
