import contextlib
import io
import json
import shutil
import sys
import tempfile
import unittest
import unittest.mock
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import composition  # noqa: E402
import package  # noqa: E402

LOCKFILE = """packages:

  '@acme/drawn@2.0.0':
    resolution: {integrity: sha512-AAAA}
"""


def plant(root: Path, name: str, text: str) -> None:
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def plant_package(root: Path, name: str, version: str, notices: str = "", under: str = "") -> None:
    folder = f"{under}node_modules/{name}"
    about = {"name": name, "version": version, "license": "MIT"}
    plant(root, f"{folder}/package.json", json.dumps(about))
    plant(root, f"{folder}/LICENSE", f"MIT License for {name}\n")
    if notices:
        plant(root, f"{folder}/THIRD_PARTY_NOTICES", notices)


def plant_tree(root: Path) -> None:
    """A plugin tree with the repository's backend and manifest, and a built bundle."""
    for name in ["main.py", "plugin.json", package.BRIDGE, package.ICON]:
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(ROOT / name, root / name)
    deps = {"@acme/drawn": "^2.0.0", "@acme/read": "link:../read"}
    about = {"name": "quicklayer", "version": "1.2.3", "license": "MIT", "dependencies": deps}
    plant(root, "package.json", json.dumps(about, indent=2) + "\n")
    for name in ["LICENSE", "NOTICE.md", "README.md"]:
        plant(root, name, f"{name}\n")
    plant(root, "pnpm-lock.yaml", LOCKFILE)
    plant(root, "dist/index.js", "export default 1;\n")
    for name, start in package.PROGRAMS.items():
        (root / name).parent.mkdir(parents=True)
        (root / name).write_bytes(start + b" program")
    plant(root, "native/THIRD_PARTY_NOTICES.md", "# Third-party notices\n")
    plant(root, "backend/__pycache__/quicklayer_bridge.pyc", "cache")
    plant_package(root, "@acme/drawn", "2.0.0", "Icons: drawn after a set of icons.\n")
    plant_package(root, "@acme/read", "0.1.0")
    plant_package(root, "@acme/carried", "3.0.0", under="node_modules/@acme/read/")
    carried = [("@acme/carried", "3.0.0"), ("@acme/drawn", "2.0.0"), ("@acme/read", "0.1.0")]
    listed = [{"name": n, "version": v, "license": "MIT"} for n, v in carried]
    plant(root, "dist/packages.json", json.dumps(listed))


def quietly(run, *args):
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        return run(*args)


class PackageTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.root = Path(self.folder.name)
        plant_tree(self.root)
        starting = unittest.mock.patch.object(package, "can_start", return_value=False)
        starting.start()
        self.addCleanup(starting.stop)
        self.zip = self.root / "quicklayer-v1.2.3.zip"

    def tearDown(self):
        self.folder.cleanup()

    def make(self) -> int:
        return quietly(package.make, self.root)

    def repack(self, name: str, data: bytes) -> None:
        """The same zip with one file's bytes replaced."""
        with zipfile.ZipFile(self.zip) as zf:
            kept = [(info, zf.read(info)) for info in zf.infolist()]
        with zipfile.ZipFile(self.zip, "w") as zf:
            for info, old in kept:
                zf.writestr(info, data if info.filename == f"quicklayer/{name}" else old)

    def test_packs_one_folder_with_the_bridge_to_the_backend(self):
        self.assertEqual(self.make(), 0)
        with zipfile.ZipFile(self.zip) as zf:
            names = zf.namelist()
            main = zf.getinfo("quicklayer/main.py")
        self.assertIn("quicklayer/backend/quicklayer_bridge.py", names)
        self.assertIn("quicklayer/assets/tab-icon.svg", names)
        self.assertFalse(any("__pycache__" in n for n in names))
        self.assertEqual(main.external_attr >> 16, 0o755)

    def test_refuses_a_package_whose_backend_does_not_start(self):
        package.can_start.return_value = True
        self.assertEqual(self.make(), 3)
        self.assertIn("the backend does not start", package.start_problems(self.zip)[0])

    @unittest.skipUnless(
        package.can_start() and (ROOT / package.LINUX_PROGRAM).is_file(),
        "needs the program built for this system",
    )
    def test_starts_the_backend_of_the_package(self):
        shutil.copy(ROOT / package.LINUX_PROGRAM, self.root / package.LINUX_PROGRAM)
        self.make()
        self.assertEqual(package.start_problems(self.zip), [])

    def test_packs_the_compiled_backend_with_its_notices(self):
        self.make()
        with zipfile.ZipFile(self.zip) as zf:
            program = zf.getinfo(f"quicklayer/{package.LINUX_PROGRAM}")
            notices = zf.read(f"quicklayer/{package.PROGRAM_NOTICES}").decode()
        self.assertEqual(program.external_attr >> 16, 0o755)
        self.assertEqual(notices, "# Third-party notices\n")

    def test_refuses_to_pack_without_the_compiled_backend(self):
        for program, start in package.PROGRAMS.items():
            (self.root / program).unlink()
            self.assertEqual(self.make(), 2)
            self.assertEqual(package.build_problem(self.root), f"{program} is missing")
            (self.root / program).write_bytes(start)

    def test_refuses_any_other_binary_and_a_program_for_another_system(self):
        self.make()
        self.repack("dist/index.js", b"\x7fELF elsewhere")
        self.repack(package.LINUX_PROGRAM, b"\xcf\xfa\xed\xfe")
        _, problems = package.package_problems(self.zip)
        self.assertIn("dist/index.js is an executable binary", problems)
        self.assertIn(f"{package.LINUX_PROGRAM} is not a program for its system", problems)

    def test_gives_the_same_bytes_for_the_same_tree(self):
        self.make()
        first = self.zip.read_bytes()
        self.make()
        self.assertEqual(self.zip.read_bytes(), first)

    def test_credits_each_bundled_package_under_its_own_heading(self):
        self.make()
        with zipfile.ZipFile(self.zip) as zf:
            notices = zf.read("quicklayer/THIRD_PARTY_NOTICES").decode().splitlines()
        self.assertIn("@acme/drawn 2.0.0 (MIT)", notices)
        self.assertIn("@acme/read 0.1.0 (MIT)", notices)
        self.assertIn("Icons: drawn after a set of icons.", notices)

    def test_credits_a_package_the_bundle_carries_through_another(self):
        self.make()
        with zipfile.ZipFile(self.zip) as zf:
            notices = zf.read("quicklayer/THIRD_PARTY_NOTICES").decode().splitlines()
        self.assertIn("@acme/carried 3.0.0 (MIT)", notices)
        self.assertIn("MIT License for @acme/carried", notices)

    def test_writes_where_each_file_comes_from_and_the_sums(self):
        self.make()
        made = composition.read_json(package.beside(self.zip, ".manifest.json"))
        files = {e["path"]: e for e in made["files"]}
        self.assertEqual(files["main.py"]["source"], "main.py")
        self.assertTrue(files["dist/index.js"]["built"])
        self.assertTrue(files["THIRD_PARTY_NOTICES"]["built"])
        integrity = {p["name"]: p["integrity"] for p in made["packages"]}
        self.assertEqual(
            integrity, {"@acme/carried": None, "@acme/drawn": "sha512-AAAA", "@acme/read": None}
        )
        sums = package.beside(self.zip, ".sha256").read_text().splitlines()
        self.assertEqual(sums[0], f"{made['sha256']}  quicklayer-v1.2.3.zip")
        self.assertEqual(len(sums), 3)

    def test_lists_the_bundled_packages_in_the_bill_of_materials(self):
        self.make()
        bom = composition.read_json(package.beside(self.zip, ".cdx.json"))
        refs = [c["purl"] for c in bom["components"]]
        self.assertEqual(
            refs,
            [
                "pkg:npm/%40acme/carried@3.0.0",
                "pkg:npm/%40acme/drawn@2.0.0",
                "pkg:npm/%40acme/read@0.1.0",
            ],
        )
        self.assertEqual(bom["components"][1]["hashes"][0]["content"], "000000")
        self.assertEqual(bom["metadata"]["component"]["version"], "1.2.3")

    def test_refuses_to_pack_without_a_production_build(self):
        (self.root / "dist" / "index.js.map").write_text("{}")
        self.assertEqual(self.make(), 2)
        (self.root / "dist" / "index.js").unlink()
        self.assertEqual(package.build_problem(self.root), "dist/index.js is missing")

    def test_refuses_to_pack_without_the_list_of_bundled_packages(self):
        (self.root / "dist" / "packages.json").unlink()
        self.assertEqual(package.build_problem(self.root), "dist/packages.json is missing")

    def test_refuses_a_licence_outside_the_allowed_list(self):
        self.make()
        listed = [{"name": "@acme/copyleft", "version": "1.0.0", "license": "GPL-3.0-only"}]
        self.repack("dist/packages.json", json.dumps(listed).encode())
        _, problems = package.package_problems(self.zip)
        self.assertIn("@acme/copyleft is under GPL-3.0-only, outside the allowed list", problems)
        self.assertEqual(package.license_problems({"package.json": b"{}"})[0][:10], "the plugin")

    def test_refuses_a_bundled_package_the_manifest_does_not_list(self):
        self.make()
        listed = json.loads((self.root / "dist" / "packages.json").read_text())
        extra = {"name": "@acme/hidden", "version": "1.0.0", "license": "MIT"}
        self.repack("dist/packages.json", json.dumps([*listed, extra]).encode())
        files, _ = package.package_problems(self.zip)
        problems = package.against_manifest(self.root, self.zip, files)
        self.assertIn("@acme/hidden 1.0.0 is bundled but not in the manifest", problems)

    def test_refuses_to_pack_a_qa_build(self):
        marks = [
            "QA sessions in memory",
            "QA settings in memory",
            "QA language",
            "QA library access",
        ]
        for mark in marks:
            (self.root / "dist" / "index.js").write_text(f'warn("{mark}");\n')
            self.assertEqual(package.build_problem(self.root), "dist/ is a QA build", mark)

    def test_refuses_a_file_changed_after_packing(self):
        self.make()
        self.repack("dist/index.js", b"export default 2;\n")
        files, _ = package.package_problems(self.zip)
        problems = package.against_manifest(self.root, self.zip, files)
        self.assertIn("dist/index.js differs from the manifest", problems)

    def test_refuses_a_source_that_differs_from_the_tree(self):
        self.make()
        plant(self.root, "main.py", "changed\n")
        self.assertEqual(quietly(package.verify, self.root, self.zip), 3)

    def test_refuses_a_debug_build_of_the_manifest(self):
        self.make()
        plugin = json.loads((self.root / "plugin.json").read_text())
        self.repack("plugin.json", json.dumps(plugin | {"flags": ["debug"]}).encode())
        _, problems = package.package_problems(self.zip)
        self.assertIn("plugin.json flags must be a list without 'debug'", problems)

    def test_refuses_a_secret_shape_or_a_home_folder(self):
        token = "gh" + "p_" + "a" * 36
        files = {"dist/index.js": token.encode(), "README.md": b"/Users/someone/x", ".env": b""}
        self.assertEqual(
            package.leak_problems(files),
            [
                "dist/index.js holds what looks like a secret or personal data",
                "README.md holds what looks like a secret or personal data",
                ".env is a file that carries keys",
            ],
        )
        self.assertEqual(package.leak_problems({"main.py": b"/home/deck/.config"}), [])

    def test_takes_an_author_address_only_in_a_licence_text(self):
        address = b"Copyright 2020 A. Author <author@gmail.com>"
        files = {package.PROGRAM_NOTICES: address, "README.md": address}
        self.assertEqual(
            package.leak_problems(files),
            ["README.md holds what looks like a secret or personal data"],
        )
        home = {package.PROGRAM_NOTICES: b"built in /Users/someone/src"}
        self.assertEqual(len(package.leak_problems(home)), 1)

    def test_refuses_more_than_one_folder_and_unsafe_paths(self):
        names = ["quicklayer/main.py", "other/x", "quicklayer/../x"]
        self.assertEqual(
            package.layout_problems(names),
            ["the package has 2 top folders", "unsafe path quicklayer/../x"],
        )


if __name__ == "__main__":
    unittest.main()
