"""The update check: QuickLayer's releases on GitHub, asked over HTTPS only when the user's check is
on, for a version newer than the one installed, and the download of that release's package: the
release asked for again by its tag, offered on the user's channel and newer than the installed
version, its package's name and digest taken from that answer, one download at a time, the file
kept once its SHA-256 matches."""

import functools
import hashlib
import hmac
import http.client
import json
import os
import queue
import re
import socket
import ssl
import tempfile
import threading
import time
import urllib.error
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
    """The release's first .zip among its files, at its own address under the release's tag, with
    its digest as GitHub gives it ("" when it gives none)."""
    for asset in release.get("assets") or []:
        if not isinstance(asset, dict):
            continue
        url, name = asset.get("browser_download_url"), asset.get("name")
        own = release_file(url) == (release.get("tag_name"), name)
        if own and name.lower().endswith(".zip"):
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


def answer_of(address: str, seconds: float) -> Any:
    """GitHub's answer about the releases at the address."""
    request = urllib.request.Request(
        address,
        headers={"Accept": "application/vnd.github+json", "User-Agent": "QuickLayer"},
    )
    verified = urllib.request.HTTPSHandler(context=tls_context())
    opener = urllib.request.build_opener(verified, Unmoved)
    with opener.open(request, timeout=seconds) as response:
        body = response.read(MAX_BODY + 1)
    if len(body) > MAX_BODY:
        raise ValueError("the releases' answer is larger than any list of releases")
    return json.loads(body)


def ask() -> Any:
    """The last thirty releases, as GitHub lists them."""
    return answer_of(f"{RELEASES}?per_page=30", ASK_SECONDS)


def latest(folder: Path, beta: bool) -> dict[str, str] | None:
    """The newest release above the installed version, or None."""
    return found(newest(ask(), beta), installed(folder))


# The hosts a release file comes from; the download and each of its redirects stay on them.
FILE_HOSTS = ("github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com")
# The whole download ends within DOWNLOAD_SECONDS, inside the frontend's thirty-second limit for a
# call, so the panel never says nothing was saved while a file is still on its way: the name
# lookup, each connection, each redirect and each read gets only the time left, STEP_SECONDS at
# most, and none starts once it is gone.
DOWNLOAD_SECONDS = 25
STEP_SECONDS = 10
MAX_PACKAGE = 64 * 1024 * 1024
PIECE = 65536
SHA256 = re.compile(r"sha256:([0-9a-f]{64})")
# A second press, or a second panel, while a download runs saves nothing more.
ONE_AT_A_TIME = threading.Lock()


class Failed(ValueError):
    """A download that saved nothing, by the code the panel tells it by."""


class Deadline:
    """The time a download has left."""

    def __init__(self, seconds: float) -> None:
        self.end = time.monotonic() + seconds

    def left(self) -> float:
        """The time the next lookup, connection or read may take; timed_out once none is left."""
        remaining = self.end - time.monotonic()
        if remaining <= 0:
            raise TimeoutError("timed_out")
        return min(STEP_SECONDS, remaining)


def looked_up(host: str, port: int, deadline: Deadline) -> list:
    """The host's addresses. Python's lookup takes no time limit, so it goes in a thread of its own,
    given up on with the download's time; a lookup that outlasts it ends unheard."""
    answers: queue.SimpleQueue = queue.SimpleQueue()

    def look() -> None:
        try:
            answers.put(socket.getaddrinfo(host, port, type=socket.SOCK_STREAM))
        except OSError as error:
            answers.put(error)

    threading.Thread(target=look, daemon=True).start()
    try:
        found = answers.get(timeout=deadline.left())
    except queue.Empty:
        raise TimeoutError("timed_out") from None
    if isinstance(found, OSError):
        raise found
    return found


def connected(addresses: list, deadline: Deadline) -> socket.socket:
    """A connection to the first of the addresses that takes one."""
    failure = OSError("no address to connect to")
    for *_, address in addresses:
        limit = deadline.left()
        try:
            return socket.create_connection(address[:2], limit)
        except OSError as error:
            failure = error
    raise failure


class TimedSocket(ssl.SSLSocket):
    """A TLS socket whose every read and write is held to the time its download has left. A
    socket's time limit holds for one call at a time, so it is set again before each one."""

    deadline: Deadline | None = None

    def recv_into(self, buffer, *args, **kwargs):
        self.keep_to_deadline()
        return super().recv_into(buffer, *args, **kwargs)

    def send(self, data, *args, **kwargs):
        self.keep_to_deadline()
        return super().send(data, *args, **kwargs)

    def keep_to_deadline(self) -> None:
        if self.deadline is not None:
            self.settimeout(self.deadline.left())


class TimedConnection(http.client.HTTPSConnection):
    """An HTTPS connection whose lookup, connection, handshake and reads keep to the download's
    deadline. http.client connects through the instance's `_create_connection`."""

    def __init__(self, host: str, *, deadline: Deadline, **kwargs: Any) -> None:
        super().__init__(host, **kwargs)
        self.deadline = deadline
        self._create_connection = self.reach

    def reach(self, address: tuple, *_: Any) -> socket.socket:
        sock = connected(looked_up(*address, self.deadline), self.deadline)
        try:
            sock.settimeout(self.deadline.left())
        except TimeoutError:
            sock.close()
            raise
        return sock

    def connect(self) -> None:
        super().connect()
        self.sock.deadline = self.deadline


class TimedHTTPS(urllib.request.HTTPSHandler):
    """HTTPS through a verified context, every connection kept to the download's deadline."""

    def __init__(self, deadline: Deadline) -> None:
        context = tls_context()
        context.sslsocket_class = TimedSocket
        super().__init__(context=context)
        self.deadline = deadline

    def https_open(self, req):
        connection = functools.partial(TimedConnection, deadline=self.deadline)
        return self.do_open(connection, req, context=self._context)


class FileHosts(urllib.request.HTTPRedirectHandler):
    """Follows a redirect only to a release file's host over HTTPS, while the download has time."""

    def __init__(self, deadline: Deadline) -> None:
        self.deadline = deadline

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = urlsplit(newurl)
        if target.scheme != "https" or target.netloc.lower() not in FILE_HOSTS:
            raise Failed("untrusted_redirect")
        self.deadline.left()
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def expected(digest: Any) -> str:
    """The hex SHA-256 a release's digest names; a digest_ error for one missing or of another
    kind."""
    text = digest.strip().lower() if isinstance(digest, str) else ""
    if not text:
        raise Failed("digest_missing")
    match = SHA256.fullmatch(text)
    if not match:
        raise Failed("digest_unsupported")
    return match.group(1)


def release_at(version: Any, deadline: Deadline) -> Any:
    """The release of the version as GitHub gives it now, asked by its tag."""
    tag = f"v{version}" if isinstance(version, str) else ""
    if not re.fullmatch(SEGMENT, tag) or rank(version) is None or version.startswith("v"):
        raise Failed("bad_version")
    return answer_of(f"{RELEASES}/tags/{tag}", min(ASK_SECONDS, deadline.left()))


def chosen(release: Any, beta: bool, installed_version: str) -> dict[str, str]:
    """The release's package, while the release is offered on the user's channel and newer than
    the installed version."""
    if not offered(release, beta):
        raise Failed("not_offered")
    mine = rank(installed_version)
    if mine is None:
        raise Failed("version_unknown")
    if rank(release["tag_name"]) <= mine:
        raise Failed("version_not_newer")
    file = package(release)
    if file is None:
        raise Failed("no_package")
    return file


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


def kept(part: str, folder: Path, name: str) -> Path:
    """Moves the checked file to a free name; the name claimed is let go if the move fails."""
    path = free_path(folder, name)
    try:
        os.replace(part, path)
    except OSError:
        path.unlink(missing_ok=True)
        raise
    return path


def stream(response, out, deadline: Deadline) -> str:
    """Writes the body to `out` and gives its SHA-256, within the size cap and the deadline."""
    digest, total = hashlib.sha256(), 0
    while True:
        deadline.left()
        piece = response.read1(PIECE)
        if not piece:
            return digest.hexdigest()
        total += len(piece)
        if total > MAX_PACKAGE:
            raise Failed("too_large")
        digest.update(piece)
        out.write(piece)


def fetched(url: str, folder: Path, name: str, sha256: str, deadline: Deadline) -> Path:
    """The release file saved under a free name in the folder, once its SHA-256 matches."""
    request = urllib.request.Request(
        url, headers={"Accept": "application/octet-stream", "User-Agent": "QuickLayer"}
    )
    opener = urllib.request.build_opener(TimedHTTPS(deadline), FileHosts(deadline))
    handle, part = tempfile.mkstemp(prefix=f"{name}.", suffix=".part", dir=folder)
    try:
        with os.fdopen(handle, "wb") as out, opener.open(request) as answer:
            body = stream(answer, out, deadline)
        if not hmac.compare_digest(body, sha256):
            raise Failed("digest_mismatch")
        return kept(part, folder, name)
    finally:
        if os.path.exists(part):
            os.remove(part)


# What kept a download from the network, and what kept its file from the disk; urllib wraps the
# cause of a failed request in a URLError.
NETWORK = (urllib.error.URLError, ConnectionError, ssl.SSLError, http.client.HTTPException)
CAUSES = ((TimeoutError, "timed_out"), (NETWORK, "network"), (OSError, "not_saved"))


def reason(error: Exception) -> str:
    """The code of a download that saved nothing; "failed" for a cause none of these is."""
    cause = getattr(error, "reason", None) if isinstance(error, urllib.error.URLError) else None
    cause = cause if isinstance(cause, Exception) else error
    if isinstance(cause, Failed):
        return str(cause)
    return next((code for kind, code in CAUSES if isinstance(cause, kind)), "failed")


def saved(plugin: Path, home: str, version: Any, beta: bool) -> dict[str, Any]:
    folder = download_folder(home)
    try:
        if folder is None:
            raise Failed("no_download_folder")
        deadline = Deadline(DOWNLOAD_SECONDS)
        file = chosen(release_at(version, deadline), beta, installed(plugin))
        path = fetched(file["url"], folder, file["name"], expected(file["digest"]), deadline)
        return {"ok": True, "path": str(path)}
    except (OSError, ValueError, http.client.HTTPException) as error:
        return {"ok": False, "error": reason(error)}


def download(plugin: Path, home: str, version: Any, beta: bool) -> dict[str, Any]:
    """Saves the package of a newer release offered on the channel in Downloads; the answer says
    where, or why not."""
    if not ONE_AT_A_TIME.acquire(blocking=False):
        return {"ok": False, "error": "busy"}
    try:
        return saved(plugin, home, version, beta)
    finally:
        ONE_AT_A_TIME.release()
