#!/usr/bin/env python3
"""Packs the production build into the zip the loader installs, writes beside it what it is made
of, and checks both, a scan for anything shaped like a secret or personal data among them.

The zip holds one folder, the plugin's: the root files, dist/, the backend at its path in the tree,
the compiled backend for Linux and Windows with the notices of the crates in it, the panel's icon
and the notices of the packages the bundle carries. Beside it go its manifest (where each file
comes from), its bill of materials (CycloneDX) and the SHA-256 sums of the three.

  package.py                 build the zip from an existing `pnpm run build`
  package.py --verify [zip]  only check a zip, and against its manifest when one is beside it
"""

import json
import platform
import re
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

import composition

ROOT = Path(__file__).resolve().parents[1]
ROOT_FILES = ["LICENSE", "NOTICE.md", "README.md", "main.py", "package.json", "plugin.json"]
ICON = "assets/tab-icon.svg"
NOTICES = "THIRD_PARTY_NOTICES"
QA_MARKS = (
    b"QA sessions in memory",
    b"QA settings in memory",
    b"QA language",
    b"QA library access",
)
BUNDLED = "dist/packages.json"
BRIDGE = "backend/quicklayer_bridge.py"
# The compiled backend main.py starts, built by `pnpm run build:backend`, and how each one begins.
LINUX_PROGRAM = "bin/linux-x86_64/quicklayer-backend"
WINDOWS_PROGRAM = "bin/windows-x86_64/quicklayer-backend.exe"
PROGRAMS = {LINUX_PROGRAM: b"\x7fELF", WINDOWS_PROGRAM: b"MZ"}
PROGRAM_NOTICES = "bin/THIRD_PARTY_NOTICES.md"
BUILT = ["dist/index.js", BUNDLED, *PROGRAMS, PROGRAM_NOTICES]
REQUIRED = [*ROOT_FILES, ICON, NOTICES, BRIDGE, *BUILT]
EXECUTABLE = ("main.py", *PROGRAMS)
# The licences a package the bundle carries, and the plugin itself, may be under.
LICENSES = {"MIT", "MIT-0", "ISC", "BSD-2-Clause", "BSD-3-Clause", "Apache-2.0", "0BSD"}
BINARIES = (b"\x7fELF", b"MZ", b"\xcf\xfa\xed\xfe", b"\xca\xfe\xba\xbe")
# What must never ship: a credential's shape (a private key, a code host's or the registry's
# token, a cloud key, a chat token, a session's JWT), personal data (a home folder on the machine
# that built it, a LAN address, a personal e-mail) and files that carry keys. Each credential's
# shape is put together from two parts, so this file holds none whole for a scan to stop at.
CREDENTIALS = [
    "-----BEGIN [A-Z ]*PRIVATE" + " KEY-----",
    "gh[pousr]" + "_[A-Za-z0-9]{30,}",
    "github" + "_pat_[A-Za-z0-9_]{30,}",
    "npm" + "_[A-Za-z0-9]{30,}",
    "AKI" + "A[0-9A-Z]{16}",
    "xox" + "[baprs]-[A-Za-z0-9-]{10,}",
    "eyJ[A-Za-z0-9_-]{10,}" + r"\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}",
]
PERSONAL = [
    r"/Users/[A-Za-z0-9_-]+/",
    r"/home/(?!deck/)[A-Za-z0-9_-]+/",
    r"192\.168\.[0-9]+\.[0-9]+",
]
EMAIL = r"[A-Za-z0-9._%+-]+@(?:gmail|hotmail|outlook|yahoo|icloud)\.com"
LEAKS = re.compile("|".join([*CREDENTIALS, *PERSONAL, EMAIL]).encode())
# A licence text carries its authors' addresses: in the notices only the rest counts.
NOTICE_LEAKS = re.compile("|".join(CREDENTIALS + PERSONAL).encode())
KEY_FILES = re.compile(r"(^|/)\.env[^/]*$|\.(pem|key)$")
# The package's backend, unpacked on its own under a stand-in loader (its logger and a settings
# folder in the scratch folder), writes a value and reads it back.
START = """
import asyncio, json, logging, os, sys, types
sys.path.insert(0, sys.argv[1])
os.environ["DECKY_PLUGIN_SETTINGS_DIR"] = os.path.join(sys.argv[2], "settings")
decky = sys.modules["decky"] = types.ModuleType("decky")
decky.logger = logging.getLogger("decky")
import main
async def run():
    plugin = main.Plugin()
    await plugin._main()
    await plugin.write_value({"name": "settings/values", "value": {"started": True}})
    print(json.dumps(await plugin.read_value({"name": "settings/values"})))
    await plugin._unload()
asyncio.run(run())
"""
STARTED = '{"started": true}'


def about(root: Path) -> dict:
    return composition.read_json(root / "package.json")


def zip_path(root: Path) -> Path:
    plugin = about(root)
    return root / f"{plugin['name']}-v{plugin['version']}.zip"


def beside(target: Path, suffix: str) -> Path:
    return target.with_name(target.name.removesuffix(".zip") + suffix)


def holds_qa(dist: Path) -> bool:
    """A build made with one of the QL_QA_ variables keeps things in memory or forced and never
    ships."""
    return any(mark in p.read_bytes() for p in dist.rglob("*.js") for mark in QA_MARKS)


def build_problem(root: Path) -> str:
    dist = root / "dist"
    problems = {
        "dist/index.js is missing": not (dist / "index.js").is_file(),
        "dist/packages.json is missing": not (dist / "packages.json").is_file(),
        "dist/ is a development build": any(dist.rglob("*.map")),
        "dist/ is a QA build": holds_qa(dist),
        **{f"{program} is missing": not (root / program).is_file() for program in PROGRAMS},
    }
    return next((problem for problem, found in problems.items() if found), "")


def files_in(folder: Path, under: Path) -> list[tuple[str, Path]]:
    found = sorted(p for p in folder.rglob("*") if p.is_file() and "__pycache__" not in p.parts)
    return [(p.relative_to(under).as_posix(), p) for p in found]


def entries(root: Path) -> list[tuple[str, Path]]:
    """The tree's files the plugin needs, by their path in the plugin's folder."""
    out = [(name, root / name) for name in [*ROOT_FILES, ICON, *PROGRAMS]]
    out.append((PROGRAM_NOTICES, root / "native" / "THIRD_PARTY_NOTICES.md"))
    return out + files_in(root / "dist", root) + files_in(root / "backend", root)


def write_zip(root: Path, target: Path, notices: str) -> None:
    top = about(root)["name"]
    files = [(name, path.read_bytes()) for name, path in entries(root)]
    target.unlink(missing_ok=True)
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for name, data in sorted([*files, (NOTICES, notices.encode())]):
            info = zipfile.ZipInfo(f"{top}/{name}")
            info.external_attr = (0o755 if name in EXECUTABLE else 0o644) << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            zf.writestr(info, data)


def contents(zf: zipfile.ZipFile) -> dict[str, bytes]:
    """The zip's files by their path in the plugin's folder."""
    names = [n for n in zf.namelist() if "/" in n and not n.endswith("/")]
    return {n.split("/", 1)[1]: zf.read(n) for n in names}


def write_release_files(root: Path, target: Path, packages: list[dict]) -> None:
    """The manifest, the bill of materials and the sums of the three, beside the zip."""
    with zipfile.ZipFile(target) as zf:
        files = contents(zf)
    made = composition.manifest(root, target, files, packages)
    written = {
        ".manifest.json": made,
        ".cdx.json": composition.bill_of_materials(about(root), made),
    }
    for suffix, document in written.items():
        beside(target, suffix).write_text(json.dumps(document, indent=2) + "\n", encoding="utf-8")
    sums = [target] + [beside(target, suffix) for suffix in written]
    lines = [f"{composition.sha256(p.read_bytes())}  {p.name}\n" for p in sums]
    beside(target, ".sha256").write_text("".join(lines), encoding="utf-8")


def layout_problems(names: list[str]) -> list[str]:
    tops = {n.split("/", 1)[0] for n in names}
    errors = [] if len(tops) == 1 else [f"the package has {len(tops)} top folders"]
    unsafe = [n for n in names if n.startswith("/") or ".." in n.split("/") or "\\" in n]
    return errors + [f"unsafe path {n}" for n in unsafe]


def mode(info: zipfile.ZipInfo) -> int:
    return info.external_attr >> 16


def links_in(zf: zipfile.ZipFile) -> list[str]:
    return [f"{i.filename} is a link" for i in zf.infolist() if mode(i) & 0o170000 == 0o120000]


def main_problems(zf: zipfile.ZipFile) -> list[str]:
    found = {i.filename.split("/", 1)[-1]: i for i in zf.infolist()}
    shut = [n for n in EXECUTABLE if n in found and not mode(found[n]) & 0o111]
    return [f"{n} is not executable" for n in shut]


def plugin_problems(files: dict[str, bytes]) -> list[str]:
    try:
        plugin = json.loads(files["plugin.json"])
    except (KeyError, ValueError) as e:
        return [f"plugin.json cannot be read: {e}"]
    flags = plugin.get("flags")
    released = isinstance(flags, list) and "debug" not in flags
    errors = [] if released else ["plugin.json flags must be a list without 'debug'"]
    icon = plugin.get("icon")
    return errors + ([] if icon in files else [f"plugin.json icon '{icon}' is not in the package"])


def file_problems(files: dict[str, bytes]) -> list[str]:
    errors = [f"missing {name}" for name in REQUIRED if name not in files]
    if any(n.endswith(".map") for n in files):
        errors.append("the package carries sourcemaps (development build)")
    binaries = [n for n, data in files.items() if data.startswith(BINARIES) and n not in PROGRAMS]
    errors += [
        f"{program} is not a program for its system"
        for program, start in PROGRAMS.items()
        if program in files and not files[program].startswith(start)
    ]
    return errors + [f"{n} is an executable binary" for n in binaries]


def bundled_in(files: dict[str, bytes]) -> list[dict]:
    try:
        listed = json.loads(files[BUNDLED])
    except (KeyError, ValueError):
        return []
    return listed if isinstance(listed, list) else []


def license_problems(files: dict[str, bytes]) -> list[str]:
    """The plugin and every package its bundle carries are under a licence of the allowed list."""
    try:
        own = [{"name": "the plugin", "license": json.loads(files["package.json"]).get("license")}]
    except (KeyError, ValueError):
        own = []
    outside = [p for p in [*own, *bundled_in(files)] if p.get("license") not in LICENSES]
    return [
        f"{p['name']} is under {p.get('license') or 'no licence'}, outside the allowed list"
        for p in outside
    ]


def leak_problems(files: dict[str, bytes]) -> list[str]:
    """Each file that holds a credential's shape or personal data, or that is a key file."""
    shapes = {NOTICES: NOTICE_LEAKS, PROGRAM_NOTICES: NOTICE_LEAKS}
    leaking = [n for n, data in files.items() if shapes.get(n, LEAKS).search(data)]
    errors = [f"{n} holds what looks like a secret or personal data" for n in leaking]
    return errors + [f"{n} is a file that carries keys" for n in files if KEY_FILES.search(n)]


def manifest_beside(target: Path) -> dict | None:
    made = beside(target, ".manifest.json")
    return composition.read_json(made) if made.is_file() else None


def provenance_problems(root: Path, made: dict) -> list[str]:
    """Said first: from a tree at another commit every source would differ for that reason
    alone."""
    head = composition.git(root, "rev-parse", "HEAD")
    here = head.strip() if head else None
    if here == made["commit"]:
        return []
    return [f"the manifest was made at commit {made['commit']}, this tree is at {here}"]


def differs(root: Path, entry: dict, files: dict[str, bytes]) -> bool:
    """Whether the package's file is not, byte for byte, the tree's file it names."""
    source = entry.get("source")
    if source is None or entry["path"] not in files:
        return False
    found = root / source
    return not found.is_file() or found.read_bytes() != files[entry["path"]]


def composition_problems(root: Path, made: dict, files: dict[str, bytes]) -> list[str]:
    """The same files as the manifest with the same bytes, each one from the tree the same as its
    source, and every package under its own heading in the notices."""
    listed = {e["path"]: e for e in made["files"]}
    errors = [f"{n} is not in the manifest" for n in files if n not in listed]
    errors += [f"{n} is in the manifest, not in the package" for n in listed if n not in files]
    errors += [
        f"{n} differs from the manifest"
        for n, data in files.items()
        if n in listed and composition.sha256(data) != listed[n]["sha256"]
    ]
    errors += [f"{n} differs from the tree" for n, e in listed.items() if differs(root, e, files)]
    heads = set(files.get(NOTICES, b"").decode("utf-8", "replace").splitlines())
    missing = [p for p in made["packages"] if composition.heading(p) not in heads]
    errors += [f"{p['name']} is not in the third-party notices" for p in missing]
    return errors + unlisted_problems(made, files)


def unlisted_problems(made: dict, files: dict[str, bytes]) -> list[str]:
    """Each package the bundle carries is one the manifest lists, at the same version."""
    listed = {(p["name"], p["version"]) for p in made["packages"]}
    carried = [p for p in bundled_in(files) if (p.get("name"), p.get("version")) not in listed]
    return [
        f"{p.get('name')} {p.get('version')} is bundled but not in the manifest" for p in carried
    ]


def against_manifest(root: Path, target: Path, files: dict[str, bytes]) -> list[str]:
    made = manifest_beside(target)
    if made is None:
        return []
    return provenance_problems(root, made) + composition_problems(root, made, files)


def package_problems(target: Path) -> tuple[dict[str, bytes], list[str]]:
    with zipfile.ZipFile(target) as zf:
        names = zf.namelist()
        files = contents(zf)
        errors = layout_problems(names) + links_in(zf) + main_problems(zf)
    errors += file_problems(files) + plugin_problems(files) + license_problems(files)
    return files, errors + leak_problems(files)


def verify(root: Path, target: Path) -> int:
    files, errors = package_problems(target)
    errors = against_manifest(root, target, files) + errors
    for e in errors:
        print(f"[verify] {e}", file=sys.stderr)
    if errors:
        return 3
    print(f"[verify] Package OK: {target.name}")
    return 0


def can_start() -> bool:
    """Whether the package holds a program for the system that builds it."""
    return sys.platform in ("linux", "win32") and platform.machine().lower() in ("x86_64", "amd64")


def start_problems(target: Path) -> list[str]:
    """The package's backend, unpacked on its own, starts and keeps a value."""
    with tempfile.TemporaryDirectory() as folder, zipfile.ZipFile(target) as zf:
        zf.extractall(folder)
        for program in Path(folder).glob("*/bin/linux-x86_64/*"):
            program.chmod(0o755)
        top = zf.namelist()[0].split("/", 1)[0]
        started = subprocess.run(
            [sys.executable, "-I", "-c", START, str(Path(folder) / top), folder],
            capture_output=True,
            text=True,
            cwd=folder,
            check=False,
        )
    if started.stdout.strip() == STARTED:
        return []
    return [f"the backend does not start: {started.stderr.strip().splitlines()[-1:]}"]


def report(errors: list[str], done: str) -> int:
    for e in errors:
        print(f"[package] {e}", file=sys.stderr)
    if errors:
        return 3
    print(f"[package] {done}")
    return 0


def make(root: Path) -> int:
    problem = build_problem(root)
    if problem:
        build = "`pnpm run build` and `pnpm run build:backend`"
        print(f"[package] {problem}: run {build} first", file=sys.stderr)
        return 2
    target = zip_path(root)
    packages = composition.packages_of(root, composition.bundled(root))
    write_zip(root, target, composition.notices(root, packages))
    write_release_files(root, target, packages)
    print(f"[package] Created {target.name}, with its manifest, bill of materials and sums")
    if problem := verify(root, target):
        return problem
    if not can_start():
        print("[package] The package holds no program for this system: its backend was not started")
        return 0
    return report(start_problems(target), "The package's backend starts")


def main(argv: list[str]) -> int:
    if argv[:1] != ["--verify"]:
        return make(ROOT)
    target = Path(argv[1]) if len(argv) > 1 else zip_path(ROOT)
    if not target.is_file():
        print(f"[verify] {target} not found", file=sys.stderr)
        return 2
    return verify(ROOT, target)


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
