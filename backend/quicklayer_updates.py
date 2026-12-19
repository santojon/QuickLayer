"""The update check: QuickLayer's releases on GitHub, asked over HTTPS only when the user's check is
on, for a version newer than the one installed, and the download of that release's package: only
this project's release files, of a newer version, kept once their SHA-256 matches the release's."""

import hashlib
import hmac
import json
import os
import re
import ssl
import tempfile
import time
import urllib.request
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

RELEASES = "https://api.github.com/repos/santojon/QuickLayer/releases"
PAGE = "https://github.com/santojon/QuickLayer/releases/tag/"
DOWNLOADS = "https://github.com/santojon/QuickLayer/releases/download/"
# A slow or silent network ends the check; the next one asks again.
ASK_SECONDS = 5
# Thirty releases' notes stay far below this.
MAX_BODY = 1024 * 1024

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


# A tag or a file name: letters, digits and `._+-`, never starting with a dot, so no part of the
# address is empty, `.` or `..`, and nothing percent-encoded reaches the server.
SEGMENT = r"[A-Za-z0-9][A-Za-z0-9._+-]*"
RELEASE_FILE = re.compile(re.escape(DOWNLOADS) + f"({SEGMENT})/({SEGMENT})")


def release_file(url: Any) -> tuple[str, str] | None:
    """The tag and the name of one of this project's release files; None for any other address."""
    match = RELEASE_FILE.fullmatch(url) if isinstance(url, str) else None
    return (match.group(1), match.group(2)) if match else None


def package(release: dict) -> dict[str, str] | None:
    """The release's first .zip among its files, with its address and its digest as GitHub gives
    it ("" when it gives none)."""
    for asset in release.get("assets") or []:
        if not isinstance(asset, dict):
            continue
        url, name = asset.get("browser_download_url"), asset.get("name")
        if isinstance(name, str) and name.lower().endswith(".zip") and release_file(url):
            digest = asset.get("digest")
            return {"url": url, "name": name, "digest": digest if isinstance(digest, str) else ""}
    return None


def found(release: dict | None, current: str) -> dict[str, Any] | None:
    """The release as the panel shows it, while it is newer than the installed version."""
    mine = rank(current)
    if release is None or mine is None or rank(release["tag_name"]) <= mine:
        return None
    tag = release["tag_name"]
    shown: dict[str, Any] = {"version": tag.lstrip("v"), "page": PAGE + tag}
    kept = package(release)
    return {**shown, "package": kept} if kept else shown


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


# The hosts a release file comes from; the download and each of its redirects stay on them.
FILE_HOSTS = ("github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com")
# The whole download, with its redirects, ends inside the frontend's thirty-second wait for a call,
# and no wait on the network lasts longer than a step.
DOWNLOAD_SECONDS = 25
STEP_SECONDS = 10
MAX_PACKAGE = 64 * 1024 * 1024
PIECE = 65536
SHA256 = re.compile(r"sha256:([0-9a-f]{64})")


class FileHosts(urllib.request.HTTPRedirectHandler):
    """Follows a redirect only to a release file's host over HTTPS."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = urlsplit(newurl)
        if target.scheme != "https" or target.netloc.lower() not in FILE_HOSTS:
            raise ValueError("redirected off the release hosts")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def expected(digest: Any) -> str:
    """The hex SHA-256 a release's digest names; a digest_ error for one missing or of another
    kind."""
    text = digest.strip().lower() if isinstance(digest, str) else ""
    if not text:
        raise ValueError("digest_missing")
    match = SHA256.fullmatch(text)
    if not match:
        raise ValueError("digest_unsupported")
    return match.group(1)


def refusal(url: Any, name: Any, installed_version: str) -> str:
    """Why a download is refused before anything is asked; "" when it may run."""
    file = release_file(url)
    if file is None:
        return "untrusted_url"
    tag, own = file
    if name != own or not own.lower().endswith(".zip"):
        return "bad_name"
    mine, theirs = rank(installed_version), rank(tag)
    if mine is None or theirs is None:
        return "version_unknown"
    return "" if theirs > mine else "version_not_newer"


def download_folder(home: str) -> Path | None:
    """Downloads, else the desktop; never the home folder itself."""
    for name in ("Downloads", "Desktop"):
        folder = Path(home, name)
        if folder.is_dir():
            return folder
    return None


def free_path(folder: Path, name: str) -> Path:
    """Claims the first of the name, then <stem>-2.zip and on, that no file in the folder holds."""
    stem, extension = os.path.splitext(name)
    for candidate in [name, *(f"{stem}-{n}{extension}" for n in range(2, 100))]:
        path = folder / candidate
        try:
            os.close(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600))
        except FileExistsError:
            continue
        return path
    raise FileExistsError("no free name for the download")


def stream(response, out, deadline: float) -> str:
    """Writes the body to `out` and gives its SHA-256, within the size cap and the deadline."""
    digest, total = hashlib.sha256(), 0
    while piece := response.read1(PIECE):
        total += len(piece)
        if total > MAX_PACKAGE or time.monotonic() > deadline:
            raise ValueError("the download is too large or too slow")
        digest.update(piece)
        out.write(piece)
    return digest.hexdigest()


def fetched(url: str, folder: Path, name: str, sha256: str) -> Path:
    """The release file saved under a free name in the folder, once its SHA-256 matches."""
    deadline = time.monotonic() + DOWNLOAD_SECONDS
    request = urllib.request.Request(
        url, headers={"Accept": "application/octet-stream", "User-Agent": "QuickLayer"}
    )
    opener = urllib.request.build_opener(
        urllib.request.HTTPSHandler(context=tls_context()), FileHosts
    )
    handle, part = tempfile.mkstemp(prefix=f"{name}.", suffix=".part", dir=folder)
    try:
        with os.fdopen(handle, "wb") as out, opener.open(request, timeout=STEP_SECONDS) as answer:
            body = stream(answer, out, deadline)
        if not hmac.compare_digest(body, sha256):
            raise ValueError("digest_mismatch")
        kept = free_path(folder, name)
        os.replace(part, kept)
        return kept
    finally:
        if os.path.exists(part):
            os.remove(part)


def download(plugin: Path, home: str, url: Any, name: Any, digest: Any) -> dict[str, Any]:
    """Saves a newer release's package in Downloads; the answer says where, or why not."""
    refused = refusal(url, name, installed(plugin))
    folder = download_folder(home)
    try:
        if refused:
            raise ValueError(refused)
        if folder is None:
            raise ValueError("no_download_folder")
        return {"ok": True, "path": str(fetched(url, folder, name, expected(digest)))}
    except (OSError, ValueError) as error:
        return {"ok": False, "error": str(error) or type(error).__name__}
