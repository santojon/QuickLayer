import asyncio
import json
import logging
import os
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import types
import unittest
import unittest.mock
import urllib.error
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

import quicklayer_files as files  # noqa: E402
import quicklayer_updates as updates  # noqa: E402


class ValuesTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.values = files.Values(self.folder.name)

    def tearDown(self):
        self.folder.cleanup()

    def test_reads_back_what_it_wrote_and_nothing_after_a_remove(self):
        self.assertIsNone(self.values.read("history/raw"))
        self.values.write("history/raw", [{"kind": "run.stop"}])
        self.assertEqual(self.values.read("history/raw"), [{"kind": "run.stop"}])
        self.values.remove("history/raw")
        self.values.remove("history/raw")
        self.assertIsNone(self.values.read("history/raw"))

    def test_leaves_only_the_file_after_a_write(self):
        self.values.write("settings/values", {"retentionDays": 90})
        self.assertEqual(os.listdir(Path(self.folder.name, "settings")), ["values.json"])

    def test_refuses_a_name_outside_its_folders(self):
        for name in ["../secret", "history", "history/../../x", "History/raw", "a/b/c", "/etc/x"]:
            with self.assertRaises(ValueError, msg=name):
                self.values.read(name)

    def test_keeps_the_old_file_when_a_write_fails(self):
        self.values.write("history/meta", {"schema": 2})
        with self.assertRaises(TypeError):
            self.values.write("history/meta", {"bad": object()})
        self.assertEqual(self.values.read("history/meta"), {"schema": 2})

    def test_derives_one_opaque_id_per_account_and_install(self):
        first = self.values.account_id("76561198000000001")
        self.assertRegex(first, r"^[0-9a-f]{32}$")
        self.assertEqual(self.values.account_id("76561198000000001"), first)
        self.assertNotEqual(self.values.account_id("76561198000000002"), first)
        with tempfile.TemporaryDirectory() as other:
            self.assertNotEqual(files.Values(other).account_id("76561198000000001"), first)
        with self.assertRaises(ValueError):
            self.values.account_id("12345")

    def test_two_first_ids_at_once_derive_from_one_secret(self):
        made = []
        real = files.keep_first

        def late(path, text):
            if not made:
                made.append(text)
                real(path, "0" * 64)
            real(path, text)

        with unittest.mock.patch.object(files, "keep_first", late):
            first = self.values.account_id("76561198000000001")
        self.assertEqual(Path(self.folder.name, "secret").read_text(), "0" * 64)
        self.assertEqual(self.values.account_id("76561198000000001"), first)

    def test_refuses_a_folder_linked_out_of_its_own(self):
        with tempfile.TemporaryDirectory() as elsewhere:
            Path(self.folder.name, "history").symlink_to(elsewhere)
            with self.assertRaises(PermissionError):
                self.values.write("history/raw", [])
            with self.assertRaises(PermissionError):
                self.values.read("history/raw")
            self.assertEqual(os.listdir(elsewhere), [])

    def test_refuses_a_value_larger_than_any_history(self):
        with unittest.mock.patch.object(files, "MAX_READ", 8):
            with self.assertRaises(ValueError):
                self.values.write("history/raw", ["a long entry"])
            self.values.write("history/raw", [1])
            Path(self.folder.name, "history", "raw.json").write_text('["a long entry"]')
            with self.assertRaises(ValueError):
                self.values.read("history/raw")


def release(tag, **more):
    return {"tag_name": tag, "draft": False, "prerelease": False, "body": "Notes", **more}


class UpdatesTest(unittest.TestCase):
    def test_ranks_versions_as_semver_does(self):
        self.assertLess(updates.rank("1.2.0-beta.2"), updates.rank("1.2.0"))
        self.assertLess(updates.rank("1.2.0-beta.2"), updates.rank("1.2.0-beta.10"))
        self.assertLess(updates.rank("v1.9.9"), updates.rank("1.10.0"))
        self.assertIsNone(updates.rank("latest"))
        self.assertIsNone(updates.rank(None))

    def test_offers_pre_releases_only_on_the_beta_channel(self):
        releases = [release("v1.1.0"), release("v1.2.0-beta.1", prerelease=True)]
        self.assertEqual(updates.newest(releases, False)["tag_name"], "v1.1.0")
        self.assertEqual(updates.newest(releases, True)["tag_name"], "v1.2.0-beta.1")

    def test_leaves_out_drafts_and_tags_that_are_not_versions(self):
        releases = [release("v2.0.0", draft=True), release("nightly"), "junk"]
        self.assertIsNone(updates.newest(releases, True))
        self.assertIsNone(updates.newest({"message": "rate limited"}, True))

    def test_answers_only_a_version_newer_than_the_installed_one(self):
        self.assertEqual(
            updates.found(release("v1.2.0"), "1.1.0"),
            {
                "version": "1.2.0",
                "page": "https://github.com/santojon/QuickLayer/releases/tag/v1.2.0",
            },
        )
        self.assertIsNone(updates.found(release("v1.1.0"), "1.1.0"))
        self.assertIsNone(updates.found(release("v1.2.0"), ""))

    def test_reads_the_installed_version_beside_the_backend(self):
        with tempfile.TemporaryDirectory() as folder:
            self.assertEqual(updates.installed(Path(folder)), "")
            (Path(folder) / "package.json").write_text('{"version": "0.3.0"}')
            self.assertEqual(updates.installed(Path(folder)), "0.3.0")

    def test_keeps_verifying_without_a_system_bundle(self):
        for bundles in [(), ("/nowhere/ca.crt",), (__file__,)]:
            context = updates.tls_context(bundles)
            self.assertEqual(context.verify_mode, updates.ssl.CERT_REQUIRED, bundles)
            self.assertTrue(context.check_hostname, bundles)

    def test_asks_through_the_verified_context(self):
        handlers = []
        real = updates.urllib.request.build_opener

        def opener(*given):
            handlers.extend(given)
            raise OSError("offline")

        with unittest.mock.patch.object(updates.urllib.request, "build_opener", opener):
            with self.assertRaises(OSError):
                updates.ask()
        https = [h for h in handlers if isinstance(h, updates.urllib.request.HTTPSHandler)]
        self.assertEqual(https[0]._context.verify_mode, updates.ssl.CERT_REQUIRED)
        self.assertIs(real, updates.urllib.request.build_opener)

    def test_asks_the_releases_once_per_check(self):
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / "package.json").write_text('{"version": "0.3.0"}')
            answer = [release("v0.4.0")]
            with unittest.mock.patch.object(updates, "ask", return_value=answer) as ask:
                self.assertEqual(updates.latest(Path(folder), False)["version"], "0.4.0")
            ask.assert_called_once_with()


FILES = "https://github.com/santojon/QuickLayer/releases/download"


def packaged(tag, digest="sha256:" + "a" * 64, **more):
    name = f"quicklayer-{tag}.zip"
    return release(
        tag,
        **more,
        assets=[
            {"name": f"quicklayer-{tag}.sha256", "browser_download_url": f"{FILES}/{tag}/x.sha256"},
            {"name": name, "browser_download_url": f"{FILES}/{tag}/{name}", "digest": digest},
        ],
    )


class Answer:
    """A response that hands its body back in two reads."""

    def __init__(self, body):
        self.pieces = [body[:3], body[3:], b""]

    def read1(self, _size):
        return self.pieces.pop(0)

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


class DownloadTest(unittest.TestCase):
    def setUp(self):
        self.place = tempfile.TemporaryDirectory()
        self.plugin = Path(self.place.name, "plugin")
        self.home = Path(self.place.name, "home")
        self.plugin.mkdir()
        (self.home / "Downloads").mkdir(parents=True)
        (self.plugin / "package.json").write_text('{"version": "0.2.0"}')

    def tearDown(self):
        self.place.cleanup()

    def served(self, body):
        opener = unittest.mock.Mock()
        opener.open.return_value = Answer(body)
        return unittest.mock.patch.object(
            updates.urllib.request, "build_opener", return_value=opener
        )

    def fetch(self, tag, digest, beta=False, given=None):
        answer = given or packaged(tag, digest)
        with unittest.mock.patch.object(updates, "answer_of", return_value=answer) as asked:
            done = updates.download(self.plugin, str(self.home), tag.lstrip("v"), beta)
        self.asked = asked
        return done

    def test_answers_the_release_package_with_its_digest(self):
        shown = updates.found(packaged("v0.3.0"), "0.2.0")
        self.assertEqual(
            shown["package"],
            {
                "url": f"{FILES}/v0.3.0/quicklayer-v0.3.0.zip",
                "name": "quicklayer-v0.3.0.zip",
                "digest": "sha256:" + "a" * 64,
            },
        )
        self.assertNotIn("package", updates.found(release("v0.3.0"), "0.2.0"))

    def test_saves_a_newer_package_whose_digest_matches(self):
        body = b"PK-zip"
        digest = "sha256:" + updates.hashlib.sha256(body).hexdigest()
        with self.served(body):
            answer = self.fetch("v0.3.0", digest)
        saved = self.home / "Downloads" / "quicklayer-v0.3.0.zip"
        self.assertEqual(answer, {"ok": True, "path": str(saved)})
        self.assertEqual(saved.read_bytes(), body)
        with self.served(body):
            self.assertTrue(
                self.fetch("v0.3.0", digest)["path"].endswith("quicklayer-v0.3.0-2.zip")
            )

    def test_keeps_nothing_whose_digest_does_not_match(self):
        with self.served(b"PK-other"):
            answer = self.fetch("v0.3.0", "sha256:" + "0" * 64)
        self.assertEqual(answer, {"ok": False, "error": "digest_mismatch"})
        self.assertEqual(os.listdir(self.home / "Downloads"), [])

    def test_asks_the_release_again_by_its_tag(self):
        with self.served(b"PK-zip"):
            self.fetch("v0.3.0", "sha256:" + "0" * 64)
        address = self.asked.call_args.args[0]
        self.assertEqual(address, f"{updates.RELEASES}/tags/v0.3.0")

    def test_takes_the_name_and_the_digest_from_the_release_itself(self):
        body = b"PK-zip"
        digest = "sha256:" + updates.hashlib.sha256(body).hexdigest()
        moved = packaged("v0.3.0", digest)
        moved["assets"][1]["name"] = "elsewhere.zip"
        with self.served(body):
            self.assertEqual(self.fetch("v0.3.0", digest, given=moved)["error"], "no_package")
            self.assertTrue(self.fetch("v0.3.0", digest)["ok"])

    def test_refuses_a_version_that_is_not_one(self):
        for version in ["latest", "v0.3.0", "0.3.0/../x", None, 3]:
            with unittest.mock.patch.object(updates, "answer_of") as asked:
                answer = updates.download(self.plugin, str(self.home), version, False)
            self.assertEqual(answer, {"ok": False, "error": "bad_version"}, version)
            asked.assert_not_called()

    def test_refuses_what_the_release_does_not_allow_before_fetching_anything(self):
        cases = [
            (packaged("v0.3.0", prerelease=True), False, "not_offered"),
            (packaged("v0.3.0", draft=True), True, "not_offered"),
            (packaged("v0.2.0"), False, "version_not_newer"),
            (packaged("v0.1.9"), False, "version_not_newer"),
            (packaged("v0.3.0", ""), False, "digest_missing"),
            (packaged("v0.3.0", "sha512:" + "a" * 128), False, "digest_unsupported"),
            (release("v0.3.0"), False, "no_package"),
        ]
        with unittest.mock.patch.object(updates.urllib.request, "build_opener") as opener:
            for given, beta, error in cases:
                tag = given["tag_name"]
                answer = self.fetch(tag, "", beta, given)
                self.assertEqual(answer, {"ok": False, "error": error}, error)
        opener.assert_not_called()

    def test_takes_a_pre_release_on_the_beta_channel(self):
        body = b"PK-zip"
        digest = "sha256:" + updates.hashlib.sha256(body).hexdigest()
        beta = packaged("v0.3.0-beta.1", digest, prerelease=True)
        with self.served(body):
            self.assertTrue(self.fetch("v0.3.0-beta.1", digest, True, beta)["ok"])

    def test_takes_one_download_at_a_time(self):
        with updates.ONE_AT_A_TIME:
            answer = self.fetch("v0.3.0", "sha256:" + "a" * 64)
        self.assertEqual(answer, {"ok": False, "error": "busy"})
        self.asked.assert_not_called()
        self.assertFalse(updates.ONE_AT_A_TIME.locked())

    def test_saves_nothing_without_a_downloads_or_desktop_folder(self):
        (self.home / "Downloads").rmdir()
        answer = self.fetch("v0.3.0", "sha256:" + "a" * 64)
        self.assertEqual(answer, {"ok": False, "error": "no_download_folder"})

    def test_follows_a_redirect_only_to_the_release_hosts(self):
        hosts = updates.FileHosts(updates.Deadline(60))
        request = updates.urllib.request.Request(f"{FILES}/v0.3.0/quicklayer-v0.3.0.zip")
        self.assertIsNotNone(hosts.redirect_request(request, None, 302, "Found", {}, MOVED))
        for elsewhere in ["https://example.com/x.zip", "http://github.com/x.zip"]:
            with self.assertRaisesRegex(ValueError, "untrusted_redirect"):
                hosts.redirect_request(request, None, 302, "Found", {}, elsewhere)

    def test_follows_no_redirect_once_the_time_is_up(self):
        hosts = updates.FileHosts(updates.Deadline(0))
        request = updates.urllib.request.Request(f"{FILES}/v0.3.0/quicklayer-v0.3.0.zip")
        with self.assertRaisesRegex(TimeoutError, "timed_out"):
            hosts.redirect_request(request, None, 302, "Found", {}, MOVED)

    def test_lets_the_claimed_name_go_when_the_move_fails(self):
        body = b"PK-zip"
        digest = "sha256:" + updates.hashlib.sha256(body).hexdigest()
        moving = unittest.mock.patch.object(updates.os, "replace", side_effect=PermissionError())
        with self.served(body), moving:
            answer = self.fetch("v0.3.0", digest)
        self.assertEqual(answer, {"ok": False, "error": "not_saved"})
        self.assertEqual(os.listdir(self.home / "Downloads"), [])

    def test_answers_a_code_for_each_failure(self):
        missing = urllib.error.HTTPError(f"{FILES}/x", 404, "Not Found", {}, None)
        self.addCleanup(missing.close)
        cases = [
            (urllib.error.URLError(ConnectionRefusedError("refused")), "network"),
            (missing, "network"),
            (urllib.error.URLError(TimeoutError("timed out")), "timed_out"),
            (ssl.SSLCertVerificationError("bad certificate"), "network"),
            (updates.Failed("untrusted_redirect"), "untrusted_redirect"),
            (OSError(28, "No space left on device"), "not_saved"),
        ]
        for error, code in cases:
            with unittest.mock.patch.object(updates, "fetched", side_effect=error):
                self.assertEqual(self.fetch("v0.3.0", "sha256:" + "a" * 64)["error"], code)
        with self.served(b"PK-zip"), unittest.mock.patch.object(updates, "MAX_PACKAGE", 4):
            self.assertEqual(self.fetch("v0.3.0", "sha256:" + "a" * 64)["error"], "too_large")
        self.assertEqual(os.listdir(self.home / "Downloads"), [])

    def test_a_name_lookup_that_hangs_ends_inside_the_time(self):
        hung = threading.Event()
        self.addCleanup(hung.set)
        lookup = unittest.mock.patch.object(
            updates.socket, "getaddrinfo", side_effect=lambda *_, **__: hung.wait(30)
        )
        with lookup, unittest.mock.patch.object(updates, "DOWNLOAD_SECONDS", 0.5):
            start = time.monotonic()
            answer = self.fetch("v0.3.0", "sha256:" + "a" * 64)
        self.assertEqual(answer, {"ok": False, "error": "timed_out"})
        self.assertLess(time.monotonic() - start, 2)
        self.assertEqual(os.listdir(self.home / "Downloads"), [])

    @unittest.skipUnless(shutil.which("openssl"), "needs openssl for a certificate")
    def test_a_server_that_stops_sending_ends_the_download_inside_the_time(self):
        cert = certificate(self.place.name)
        trusted = unittest.mock.patch.object(
            updates, "tls_context", return_value=ssl.create_default_context(cafile=cert)
        )
        for sent in [b"", b"HTTP/1.1 200 OK\r\nContent-Length: 1000\r\n\r\n" + b"x" * 500]:
            server = Stalling(cert, sent)
            self.addCleanup(server.close)
            here = unittest.mock.patch.object(
                updates.socket, "getaddrinfo", return_value=server.address()
            )
            with self.subTest(sent=len(sent)), trusted, here:
                with unittest.mock.patch.object(updates, "DOWNLOAD_SECONDS", 1):
                    start = time.monotonic()
                    answer = self.fetch("v0.3.0", "sha256:" + "a" * 64)
                self.assertEqual(answer, {"ok": False, "error": "timed_out"})
                self.assertLess(time.monotonic() - start, 3)
                self.assertEqual(os.listdir(self.home / "Downloads"), [])


MOVED = "https://release-assets.githubusercontent.com/github-production-release-asset/1"


def certificate(folder):
    """A self-signed certificate for github.com, its key beside it; the path of both."""
    path = str(Path(folder, "github.pem"))
    made = ["openssl", "req", "-x509", "-nodes", "-days", "1", "-subj", "/CN=github.com"]
    key = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-keyout", path]
    names = ["-addext", "subjectAltName=DNS:github.com", "-out", path + ".crt"]
    subprocess.run(made + key + names, check=True, capture_output=True)
    Path(path).write_text(Path(path + ".crt").read_text() + Path(path).read_text())
    return path


class Stalling:
    """A TLS server on this machine that reads one request, sends `sent` and then nothing more,
    holding the connection open."""

    def __init__(self, cert, sent):
        self.context = ssl.create_default_context(ssl.Purpose.CLIENT_AUTH)
        self.context.load_cert_chain(cert)
        self.listener = socket.create_server(("127.0.0.1", 0))
        self.sent = sent
        self.done = threading.Event()
        threading.Thread(target=self.serve, daemon=True).start()

    def address(self):
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", self.listener.getsockname())]

    def serve(self):
        connection, _ = self.listener.accept()
        with self.context.wrap_socket(connection, server_side=True) as tls:
            tls.recv(65536)
            tls.sendall(self.sent)
            self.done.wait(30)

    def close(self):
        self.done.set()
        self.listener.close()


class HomeFilesTest(unittest.TestCase):
    def setUp(self):
        self.home = tempfile.TemporaryDirectory()
        self.root = self.home.name

    def tearDown(self):
        self.home.cleanup()

    def test_saves_and_opens_a_file_inside_the_home_folder(self):
        folder = Path(self.root, "Documents")
        folder.mkdir()
        name = files.save_text(self.root, str(folder), "quicklayer-history.json", '{"a":1}')
        self.assertEqual(name, "quicklayer-history.json")
        self.assertEqual(files.open_text(self.root, str(folder / name)), '{"a":1}')

    def test_refuses_a_place_outside_the_home_folder(self):
        with tempfile.TemporaryDirectory() as elsewhere:
            with self.assertRaises(PermissionError):
                files.save_text(self.root, elsewhere, "history.json", "{}")
            with self.assertRaises(PermissionError):
                files.open_text(self.root, str(Path(self.root, "..", Path(elsewhere).name, "x")))

    def test_saves_a_full_backup_under_its_own_extension(self):
        name = files.save_text(self.root, self.root, "quicklayer-2026-12-11.slvault", "{}")
        self.assertEqual(name, "quicklayer-2026-12-11.slvault")
        self.assertEqual(files.open_text(self.root, str(Path(self.root, name))), "{}")

    def test_refuses_a_name_that_is_not_a_plain_history_or_backup_file(self):
        for name in ["../x.json", "x.txt", ".hidden.json", "a/b.json", "x.slvault.zip"]:
            with self.assertRaises(ValueError, msg=name):
                files.save_text(self.root, self.root, name, "{}")

    def test_starts_in_the_folder_asked_for_while_it_is_there(self):
        root = str(Path(self.root).resolve())
        self.assertEqual(files.start_folder(self.root, "~/Downloads"), root)
        Path(self.root, "Downloads").mkdir()
        self.assertEqual(files.start_folder(self.root, "~/Downloads"), f"{root}/Downloads")
        self.assertEqual(files.start_folder(self.root, "~"), root)
        self.assertEqual(files.start_folder(self.root, "/"), root)

    def test_lists_folders_then_files_without_the_hidden_ones(self):
        for name in ["b.json", "A.slvault", ".secret"]:
            Path(self.root, name).write_text("{}")
        Path(self.root, "Zeta").mkdir()
        listed = files.list_folder(self.root, self.root)
        self.assertEqual([e["name"] for e in listed["entries"]], ["Zeta", "A.slvault", "b.json"])
        self.assertEqual([e["folder"] for e in listed["entries"]], [True, False, False])
        self.assertIsNone(listed["parent"])
        self.assertFalse(listed["truncated"])
        inner = files.list_folder(self.root, str(Path(self.root, "Zeta")))
        self.assertEqual(inner["parent"], str(Path(self.root).resolve()))

    def test_lists_no_folder_outside_the_home_folder(self):
        with self.assertRaises(PermissionError):
            files.list_folder(self.root, str(Path(self.root).parent))

    def test_cuts_a_long_folder_and_says_so(self):
        for at in range(files.MAX_ENTRIES + 1):
            Path(self.root, f"{at:04}.json").write_text("")
        listed = files.list_folder(self.root, self.root)
        self.assertEqual(len(listed["entries"]), files.MAX_ENTRIES)
        self.assertTrue(listed["truncated"])

    def test_never_saves_over_a_file_already_there(self):
        Path(self.root, "quicklayer-history.json").write_text("kept")
        name = files.save_text(self.root, self.root, "quicklayer-history.json", "{}")
        self.assertEqual(name, "quicklayer-history-2.json")
        self.assertEqual(Path(self.root, "quicklayer-history.json").read_text(), "kept")
        self.assertEqual(Path(self.root, name).read_text(), "{}")

    def test_saves_only_into_a_folder_there(self):
        with self.assertRaises(NotADirectoryError):
            files.save_text(self.root, str(Path(self.root, "missing")), "history.json", "{}")
        self.assertFalse(Path(self.root, "missing").exists())

    def test_leaves_no_file_when_an_export_is_too_large(self):
        with unittest.mock.patch.object(files, "MAX_READ", 4):
            with self.assertRaises(ValueError):
                files.save_text(self.root, self.root, "history.json", '{"a":1}')
        self.assertEqual(os.listdir(self.root), [])

    def test_opens_only_a_history_or_backup_file(self):
        Path(self.root, "notes.txt").write_text("{}")
        with self.assertRaises(ValueError):
            files.open_text(self.root, str(Path(self.root, "notes.txt")))

    def test_opens_no_file_that_holds_a_key_nor_a_link_to_it(self):
        secret = Path(self.root, files.NEVER_READ[0])
        secret.write_text("{}")
        linked = Path(self.root, "history.json")
        linked.symlink_to(secret)
        for path in [secret, linked]:
            with self.assertRaises(PermissionError, msg=path.name):
                files.open_text(self.root, str(path))

    def test_opens_no_pipe_or_folder_under_a_history_name(self):
        os.mkfifo(Path(self.root, "pipe.json"))
        Path(self.root, "folder.json").mkdir()
        for name in ["pipe.json", "folder.json"]:
            with self.assertRaises((ValueError, OSError), msg=name):
                files.open_text(self.root, str(Path(self.root, name)))

    def test_refuses_a_file_larger_than_any_history(self):
        big = Path(self.root, "big.json")
        big.write_bytes(b" " * (files.MAX_READ + 1))
        with self.assertRaises(ValueError):
            files.open_text(self.root, str(big))


class PluginTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        loader = types.ModuleType("decky")
        loader.logger = logging.getLogger("loader")
        loader.DECKY_PLUGIN_SETTINGS_DIR = self.folder.name
        sys.modules["decky"] = loader
        os.environ.pop("DECKY_PLUGIN_SETTINGS_DIR", None)
        sys.path.insert(0, str(ROOT))
        import main

        main.decky = loader
        main.values.cache_clear()
        self.plugin = main.Plugin()

    def tearDown(self):
        self.folder.cleanup()

    def test_takes_its_arguments_as_one_dictionary_or_as_keywords(self):
        run = asyncio.run
        run(self.plugin.write_value({"name": "settings/values", "value": {"a": 1}}))
        self.assertEqual(run(self.plugin.read_value(name="settings/values")), {"a": 1})
        stored = Path(self.folder.name, "settings", "values.json").read_text()
        self.assertEqual(json.loads(stored), {"a": 1})

    def test_downloads_on_the_channel_the_settings_saved(self):
        run = asyncio.run
        import main

        with unittest.mock.patch.object(main.updates, "download", return_value={}) as download:
            run(self.plugin.download_release({"version": "0.3.0", "beta": True}))
            beta = {"name": "settings/values", "value": {"betaChannel": True}}
            run(self.plugin.write_value(beta))
            run(self.plugin.download_release(version="0.3.0-beta.1"))
            Path(self.folder.name, "settings", "values.json").write_text("{")
            run(self.plugin.download_release({"version": "0.3.0"}))
        given = [(call.args[2], call.args[3]) for call in download.call_args_list]
        self.assertEqual(given, [("0.3.0", False), ("0.3.0-beta.1", True), ("0.3.0", False)])

    def test_checks_on_the_channel_the_settings_saved_whatever_the_caller_says(self):
        run = asyncio.run
        import main

        saved = Path(self.folder.name, "settings", "values.json")
        with unittest.mock.patch.object(main.updates, "latest", return_value=None) as latest:
            run(self.plugin.latest_release({"beta": True}))
            run(self.plugin.write_value(name="settings/values", value={"betaChannel": True}))
            run(self.plugin.latest_release())
            run(self.plugin.latest_release({"beta": False}))
            run(self.plugin.write_value(name="settings/values", value={"betaChannel": "yes"}))
            run(self.plugin.latest_release(beta=True))
            saved.write_text("{")
            run(self.plugin.latest_release({"beta": True}))
            saved.unlink()
            run(self.plugin.latest_release({"beta": True}))
        channels = [call.args[1] for call in latest.call_args_list]
        self.assertEqual(channels, [False, True, True, False, False, False])

    def test_starts_the_picker_at_home_for_a_folder_not_there(self):
        missing = "~/no-such-folder-here"
        home = str(Path.home().resolve())
        self.assertEqual(asyncio.run(self.plugin.start_folder({"path": missing})), home)


if __name__ == "__main__":
    unittest.main()
