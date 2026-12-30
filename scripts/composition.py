"""What the package is made of: where each of its files comes from, the packages its bundle carries
with their notices, and the bill of materials that lists them."""

import base64
import hashlib
import json
import re
import subprocess
import uuid
from pathlib import Path

# The build's own output, with no file at the same path in the tree.
BUILT = ("dist/", "bin/", "THIRD_PARTY_NOTICES")
BUILD = "pnpm run build"
LOCKED = re.compile(
    r"^  '?(?P<key>[^\s']+)'?:\n    resolution: \{integrity: (?P<integrity>[^,}\s]+)", re.M
)
SPDX_ID = re.compile(r"^[A-Za-z0-9.+-]+$")
RULE = "-" * 79


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def read_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def package_dir(root: Path, name: str) -> Path:
    """Where a bundled package is installed: beside the plugin's own dependencies, or, for one the
    bundle carries through another package, beside that package's."""
    direct = read_json(root / "package.json").get("dependencies", {})
    holders = [root, *((root / "node_modules" / d).resolve() for d in sorted(direct))]
    found = (h / "node_modules" / name for h in holders)
    return next((f.resolve() for f in found if (f / "package.json").is_file()), root / name)


def bundled(root: Path) -> list[dict]:
    """The packages the build found in the bundle, by name, version and licence; React is not
    among them, since it is the client's."""
    return read_json(root / "dist" / "packages.json")


def integrities(lockfile: str) -> dict[str, str]:
    """Each registry package's integrity in the lockfile, by `name@version`."""
    return {m["key"]: m["integrity"] for m in LOCKED.finditer(lockfile)}


def packages_of(root: Path, found: list[dict]) -> list[dict]:
    """The packages with the lockfile's integrity when they came from the registry: a linked one
    has none."""
    locked = integrities((root / "pnpm-lock.yaml").read_text(encoding="utf-8"))
    return [
        {
            "name": p["name"],
            "version": p["version"],
            "license": p.get("license", ""),
            "integrity": locked.get(f"{p['name']}@{p['version']}"),
        }
        for p in found
    ]


def heading(package: dict) -> str:
    return f"{package['name']} {package['version']} ({package['license']})"


def section(root: Path, package: dict) -> str:
    folder = package_dir(root, package["name"])
    found = [folder / name for name in ("LICENSE", "THIRD_PARTY_NOTICES")]
    texts = [f.read_text(encoding="utf-8").strip() for f in found if f.is_file()]
    return "\n".join([RULE, heading(package), RULE, "", *texts])


def notices(root: Path, packages: list[dict]) -> str:
    """Each package the bundle carries, under a heading line of its own (name, version and
    license), with its license text and its own third-party notices."""
    head = [
        "Third-party notices for QuickLayer",
        "==================================",
        "",
        "The plugin's bundle carries code of the packages below, each under its own license.",
    ]
    return "\n".join([*head, *(f"\n{section(root, p)}" for p in packages)]) + "\n"


def git(root: Path, *args: str) -> str | None:
    try:
        done = subprocess.run(
            ["git", "-C", str(root), *args], capture_output=True, text=True, check=False
        )
    except OSError:
        return None
    return done.stdout if done.returncode == 0 else None


def committed_blobs(root: Path, sources: list[str]) -> dict[str, str]:
    listed = git(root, "ls-tree", "-r", "HEAD", "--", *sources) or ""
    blobs = {}
    for line in listed.splitlines():
        meta, _, path = line.partition("\t")
        blobs[path] = meta.split()[-1]
    return blobs


def changed_since_commit(root: Path, sources: list[str]) -> list[str]:
    """The files among `sources` whose bytes are not the commit's. When they cannot be hashed, none
    of them can be said to be the commit's."""
    hashed = git(root, "hash-object", "--", *sources)
    if hashed is None:
        return list(sources)
    committed = committed_blobs(root, sources)
    return [s for s, blob in zip(sources, hashed.split(), strict=True) if committed.get(s) != blob]


def file_entry(name: str, data: bytes) -> dict:
    entry = {"path": name, "sha256": sha256(data), "size": len(data)}
    return entry | ({"built": True} if name.startswith(BUILT) else {"source": name})


def manifest(root: Path, package: Path, files: dict[str, bytes], packages: list[dict]) -> dict:
    """Each file of the package with its origin and SHA-256, the commit it was built from, and the
    packages its bundle carries."""
    entries = [file_entry(name, data) for name, data in sorted(files.items())]
    sources = [e["source"] for e in entries if "source" in e]
    head = git(root, "rev-parse", "HEAD")
    return {
        "package": package.name,
        "sha256": sha256(package.read_bytes()),
        "commit": head.strip() if head else None,
        "changed": changed_since_commit(root, sources) if head else sources,
        "build": BUILD,
        "packages": packages,
        "files": entries,
    }


def purl(name: str, version: str) -> str:
    return f"pkg:npm/{name.replace('@', '%40', 1)}@{version}"


def licenses(expression: str) -> dict:
    if not expression:
        return {}
    if SPDX_ID.match(expression):
        return {"licenses": [{"license": {"id": expression}}]}
    return {"licenses": [{"expression": expression}]}


def hashes(integrity: str | None) -> dict:
    """The lockfile's SHA-512 of the package's tarball, as CycloneDX writes a hash."""
    if not integrity or not integrity.startswith("sha512-"):
        return {}
    return {"hashes": [{"alg": "SHA-512", "content": base64.b64decode(integrity[7:]).hex()}]}


def component(p: dict) -> dict:
    scope, _, name = p["name"].rpartition("/")
    return {
        "type": "library",
        "bom-ref": purl(p["name"], p["version"]),
        **({"group": scope} if scope else {}),
        "name": name,
        "version": p["version"],
        "purl": purl(p["name"], p["version"]),
        **licenses(p["license"]),
        **hashes(p["integrity"]),
    }


def bill_of_materials(about: dict, made: dict) -> dict:
    """A CycloneDX document of the package (`about` is the plugin's package.json) and of the
    packages the manifest `made` lists. The same package gives the same document."""
    root = f"{about['name']}@{about['version']}"
    components = [component(p) for p in made["packages"]]
    return {
        "bomFormat": "CycloneDX",
        "specVersion": "1.6",
        "serialNumber": f"urn:uuid:{uuid.uuid5(uuid.NAMESPACE_OID, made['sha256'])}",
        "version": 1,
        "metadata": {
            "component": {
                "type": "application",
                "bom-ref": root,
                "name": about["name"],
                "version": about["version"],
                **licenses(about.get("license", "")),
                "hashes": [{"alg": "SHA-256", "content": made["sha256"]}],
            },
        },
        "components": components,
        "dependencies": [{"ref": root, "dependsOn": [c["bom-ref"] for c in components]}],
    }
