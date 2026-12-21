import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "release_assets.py"
VERIFY = ROOT / "scripts" / "verify-attestations.sh"
sys.path.insert(0, str(SCRIPT.parent))

import release_assets  # noqa: E402

BESIDE = [".manifest.json", ".cdx.json", ".sha256"]
# A stand-in for the GitHub CLI: it keeps each call's arguments and fails the first GH_FAILS calls.
GH = '#!/bin/sh\necho "$*" >> "$GH_LOG"\n[ "$(wc -l < "$GH_LOG")" -gt "$GH_FAILS" ]\n'
RUN = {
    "GITHUB_REPOSITORY": "santojon/QuickLayer",
    "GITHUB_WORKFLOW_REF": "santojon/QuickLayer/.github/workflows/release.yml@refs/tags/v0.3.0",
    "GITHUB_REF": "refs/tags/v0.3.0",
    "GITHUB_SHA": "0123abcd",
    "VERIFY_PAUSE": "0",
}


def package(folder: Path, version: str = "0.3.0", beside: list[str] = BESIDE) -> list[str]:
    stem = folder / f"quicklayer-v{version}"
    for suffix in [".zip", *beside]:
        Path(f"{stem}{suffix}").write_bytes(f"{version}{suffix}".encode())
    return [f"{stem}{suffix}" for suffix in [".zip", *beside]]


def release(files: list[str], changed: dict[str, str] | None = None) -> dict:
    changed = changed or {}
    assets = []
    for file in files:
        name = Path(file).name
        digest = changed.get(name, hashlib.sha256(Path(file).read_bytes()).hexdigest())
        assets.append({"name": name, "digest": f"sha256:{digest}"})
    return {"id": 7, "draft": True, "assets": assets}


def run(*args: str, given: str = "") -> subprocess.CompletedProcess:
    command = [sys.executable, str(SCRIPT), *args]
    return subprocess.run(command, input=given, capture_output=True, text=True)


class PickCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.folder = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_one_package_with_its_files_beside_it_is_picked_as_step_outputs(self):
        files = package(self.folder)
        done = run("pick", str(self.folder))
        self.assertEqual(done.returncode, 0)
        listed = "\n".join(files)
        self.assertEqual(done.stdout, f"package={files[0]}\nfiles<<FILES\n{listed}\nFILES\n")

    def test_no_package_or_two_fail(self):
        self.assertIn("found 0", run("pick", str(self.folder)).stderr)
        package(self.folder, "0.3.0")
        package(self.folder, "0.3.1")
        done = run("pick", str(self.folder))
        self.assertEqual((done.returncode, done.stdout), (1, ""))
        self.assertIn("expected one package, found 2", done.stderr)

    def test_a_package_without_its_manifest_fails(self):
        package(self.folder, beside=[".cdx.json", ".sha256"])
        _, errors = release_assets.pick(str(self.folder))
        missing = self.folder / "quicklayer-v0.3.0.manifest.json"
        self.assertEqual(errors, [f"missing beside the package: {missing}"])


class MatchCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.files = package(Path(self.tmp.name))

    def tearDown(self):
        self.tmp.cleanup()

    def match(self, answer: dict) -> subprocess.CompletedProcess:
        return run("match", *self.files, given=json.dumps(answer))

    def test_the_uploaded_files_with_the_local_bytes_match(self):
        self.assertEqual(self.match(release(self.files)).returncode, 0)

    def test_a_file_uploaded_with_other_bytes_fails(self):
        done = self.match(release(self.files, {"quicklayer-v0.3.0.zip": "0" * 64}))
        self.assertEqual(done.returncode, 1)
        self.assertIn("quicklayer-v0.3.0.zip was uploaded as sha256:" + "0" * 64, done.stderr)

    def test_a_file_not_uploaded_fails(self):
        done = self.match(release(self.files[1:]))
        self.assertEqual(done.returncode, 1)
        self.assertIn("quicklayer-v0.3.0.zip was not uploaded", done.stderr)


class VerifyCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.folder = Path(self.tmp.name)
        (self.folder / "gh").write_text(GH)
        (self.folder / "gh").chmod(0o755)
        self.log = self.folder / "gh.log"

    def tearDown(self):
        self.tmp.cleanup()

    def verify(self, files: list[str], fails: int = 0, given: dict = RUN):
        self.log.write_text("")
        env = {"PATH": f"{self.folder}:/usr/bin:/bin", "GH_LOG": str(self.log), **given}
        env["GH_FAILS"] = str(fails)
        command = ["bash", str(VERIFY), *files]
        done = subprocess.run(command, env=env, capture_output=True, text=True)
        return done, self.log.read_text().splitlines()

    def test_each_file_is_verified_against_this_repository_workflow_ref_and_commit(self):
        done, calls = self.verify(["a.zip", "a.cdx.json"])
        self.assertEqual(done.returncode, 0)
        expected = [
            f"attestation verify {name} --repo santojon/QuickLayer "
            "--signer-workflow santojon/QuickLayer/.github/workflows/release.yml "
            "--source-ref refs/tags/v0.3.0 --source-digest 0123abcd"
            for name in ["a.zip", "a.cdx.json"]
        ]
        self.assertEqual(calls, expected)

    def test_a_check_that_fails_once_is_tried_again(self):
        done, calls = self.verify(["a.zip"], fails=1)
        self.assertEqual((done.returncode, len(calls)), (0, 2))

    def test_a_check_that_keeps_failing_stops_the_release(self):
        done, calls = self.verify(["a.zip", "b.zip"], fails=99)
        self.assertEqual((done.returncode, len(calls)), (1, 3))
        self.assertIn("the attestation of a.zip does not verify", done.stderr)

    def test_a_run_without_its_identity_verifies_nothing(self):
        partial = {key: value for key, value in RUN.items() if key != "GITHUB_SHA"}
        done, calls = self.verify(["a.zip"], given=partial)
        self.assertNotEqual(done.returncode, 0)
        self.assertEqual(calls, [])


if __name__ == "__main__":
    unittest.main()
