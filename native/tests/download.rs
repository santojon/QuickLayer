use std::collections::HashMap;
use std::fs;
use std::io::{self, Cursor, Read};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, mpsc};

use quicklayer_plugin_backend::download::Updates;
use quicklayer_plugin_backend::releases::RELEASES;
use quicklayer_plugin_backend::web::{Answer, Fault, Times, Web};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tempfile::TempDir;

const FILES: &str = "https://github.com/santojon/QuickLayer/releases/download";

#[derive(Clone)]
enum Served {
    Body(u16, Vec<u8>),
    Moved(&'static str),
    Endless,
    Stalled,
    Fails(Fault),
}

struct Endless;

impl Read for Endless {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        buf.fill(0);
        Ok(buf.len())
    }
}

struct Stalled;

impl Read for Stalled {
    fn read(&mut self, _: &mut [u8]) -> io::Result<usize> {
        Err(io::ErrorKind::TimedOut.into())
    }
}

#[derive(Default)]
struct Fake {
    served: HashMap<String, Served>,
    asked: Mutex<Vec<String>>,
    hold: Mutex<Option<mpsc::Receiver<()>>>,
}

fn answer(served: Served) -> Result<Answer, Fault> {
    let (status, location, body): (u16, _, Box<dyn Read + Send>) = match served {
        Served::Body(status, body) => (status, None, Box::new(Cursor::new(body))),
        Served::Moved(to) => (302, Some(to.to_owned()), Box::new(io::empty())),
        Served::Endless => (200, None, Box::new(Endless)),
        Served::Stalled => (200, None, Box::new(Stalled)),
        Served::Fails(fault) => return Err(fault),
    };
    Ok(Answer {
        status,
        location,
        body,
    })
}

impl Web for Fake {
    fn get(&self, url: &str, _: &str, _: Times) -> Result<Answer, Fault> {
        self.asked.lock().unwrap().push(url.to_owned());
        if let Some(gate) = self.hold.lock().unwrap().take() {
            gate.recv().ok();
        }
        answer(
            self.served
                .get(url)
                .cloned()
                .unwrap_or(Served::Body(404, Vec::new())),
        )
    }
}

struct Shared(Arc<Fake>);

impl Web for Shared {
    fn get(&self, url: &str, accept: &str, times: Times) -> Result<Answer, Fault> {
        self.0.get(url, accept, times)
    }
}

fn digest_of(body: &[u8]) -> String {
    let hex: String = Sha256::digest(body)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    format!("sha256:{hex}")
}

fn release(tag: &str, more: Value) -> Value {
    let mut out = json!({ "tag_name": tag, "draft": false, "prerelease": false, "body": "Notes" });
    out.as_object_mut()
        .unwrap()
        .extend(more.as_object().unwrap().clone());
    out
}

fn packaged(tag: &str, digest: &str, more: Value) -> Value {
    let name = format!("quicklayer-{tag}.zip");
    let assets = json!([
        { "name": format!("quicklayer-{tag}.sha256"), "browser_download_url": format!("{FILES}/{tag}/x.sha256") },
        { "name": name, "browser_download_url": format!("{FILES}/{tag}/{name}"), "digest": digest },
    ]);
    let mut out = release(tag, more);
    out["assets"] = assets;
    out
}

struct Place {
    folder: TempDir,
    fake: Fake,
    beta: bool,
}

impl Place {
    fn new() -> Self {
        let folder = tempfile::tempdir().unwrap();
        fs::create_dir_all(folder.path().join("plugin")).unwrap();
        fs::create_dir_all(folder.path().join("home/Downloads")).unwrap();
        let manifest = folder.path().join("plugin/package.json");
        fs::write(manifest, r#"{"version": "0.2.0"}"#).unwrap();
        Self {
            folder,
            fake: Fake::default(),
            beta: false,
        }
    }

    fn downloads(&self) -> PathBuf {
        self.folder.path().join("home/Downloads")
    }

    fn release(mut self, given: &Value) -> Self {
        let tag = given["tag_name"].as_str().unwrap();
        let body = serde_json::to_vec(given).unwrap();
        self.fake
            .served
            .insert(format!("{RELEASES}/tags/{tag}"), Served::Body(200, body));
        self
    }

    fn file(mut self, tag: &str, served: Served) -> Self {
        let url = format!("{FILES}/{tag}/quicklayer-{tag}.zip");
        self.fake.served.insert(url, served);
        self
    }

    fn at(mut self, url: &str, served: Served) -> Self {
        self.fake.served.insert(url.to_owned(), served);
        self
    }

    fn updates(self) -> (Updates, Arc<Fake>, TempDir) {
        let (fake, beta) = (Arc::new(self.fake), self.beta);
        let home = self
            .folder
            .path()
            .join("home")
            .to_string_lossy()
            .into_owned();
        let plugin = self.folder.path().join("plugin");
        let updates = Updates::new(
            Box::new(Shared(fake.clone())),
            plugin,
            home,
            Box::new(move || beta),
        );
        (updates, fake, self.folder)
    }
}

fn saved_names(folder: &TempDir) -> Vec<String> {
    let downloads = folder.path().join("home/Downloads");
    let names = fs::read_dir(downloads)
        .unwrap()
        .map(|e| e.unwrap().file_name());
    names.map(|n| n.to_string_lossy().into_owned()).collect()
}

fn error_of(place: Place, version: &str) -> Value {
    place.updates().0.download(&json!(version))["error"].clone()
}

#[test]
fn saves_a_newer_package_whose_digest_matches() {
    let body = b"PK-zip".to_vec();
    let place = Place::new().release(&packaged("v0.3.0", &digest_of(&body), json!({})));
    let saved = place.downloads().join("quicklayer-v0.3.0.zip");
    let (updates, _, _folder) = place
        .file("v0.3.0", Served::Body(200, body.clone()))
        .updates();
    let answer = updates.download(&json!("0.3.0"));
    assert_eq!(
        answer,
        json!({ "ok": true, "path": saved.to_string_lossy() })
    );
    assert_eq!(fs::read(&saved).unwrap(), body);
    let again = updates.download(&json!("0.3.0"));
    assert!(
        again["path"]
            .as_str()
            .unwrap()
            .ends_with("quicklayer-v0.3.0-2.zip")
    );
}

#[test]
fn keeps_nothing_whose_digest_does_not_match() {
    let zeros = format!("sha256:{}", "0".repeat(64));
    let place = Place::new().release(&packaged("v0.3.0", &zeros, json!({})));
    let (updates, fake, folder) = place
        .file("v0.3.0", Served::Body(200, b"PK-other".to_vec()))
        .updates();
    assert_eq!(
        updates.download(&json!("0.3.0"))["error"],
        "digest_mismatch"
    );
    assert!(saved_names(&folder).is_empty());
    assert_eq!(
        fake.asked.lock().unwrap()[0],
        format!("{RELEASES}/tags/v0.3.0")
    );
}

#[test]
fn takes_the_name_and_the_digest_from_the_release_itself() {
    let mut moved = packaged("v0.3.0", &digest_of(b"PK-zip"), json!({}));
    moved["assets"][1]["name"] = json!("elsewhere.zip");
    assert_eq!(
        error_of(Place::new().release(&moved), "0.3.0"),
        "no_package"
    );
}

#[test]
fn refuses_a_version_that_is_not_one() {
    for version in [
        json!("latest"),
        json!("v0.3.0"),
        json!("0.3.0/../x"),
        Value::Null,
        json!(3),
    ] {
        let (updates, fake, _folder) = Place::new().updates();
        assert_eq!(
            updates.download(&version)["error"],
            "bad_version",
            "{version}"
        );
        assert!(fake.asked.lock().unwrap().is_empty());
    }
}

#[test]
fn refuses_what_the_release_does_not_allow_before_fetching_anything() {
    let a = format!("sha256:{}", "a".repeat(64));
    let cases = [
        (
            packaged("v0.3.0", &a, json!({"prerelease": true})),
            false,
            "not_offered",
        ),
        (
            packaged("v0.3.0", &a, json!({"draft": true})),
            true,
            "not_offered",
        ),
        (
            packaged("v0.2.0", &a, json!({})),
            false,
            "version_not_newer",
        ),
        (
            packaged("v0.1.9", &a, json!({})),
            false,
            "version_not_newer",
        ),
        (packaged("v0.3.0", "", json!({})), false, "digest_missing"),
        (
            packaged("v0.3.0", &format!("sha512:{}", "a".repeat(128)), json!({})),
            false,
            "digest_unsupported",
        ),
        (release("v0.3.0", json!({})), false, "no_package"),
    ];
    for (given, beta, error) in cases {
        let tag = given["tag_name"].as_str().unwrap().to_owned();
        let mut place = Place::new().release(&given);
        place.beta = beta;
        let (updates, fake, _folder) = place.updates();
        assert_eq!(
            updates.download(&json!(tag.trim_start_matches('v')))["error"],
            error
        );
        assert_eq!(fake.asked.lock().unwrap().len(), 1, "{error}");
    }
}

#[test]
fn takes_a_pre_release_on_the_beta_channel() {
    let body = b"PK-zip".to_vec();
    let given = packaged(
        "v0.3.0-beta.1",
        &digest_of(&body),
        json!({"prerelease": true}),
    );
    let mut place = Place::new()
        .release(&given)
        .file("v0.3.0-beta.1", Served::Body(200, body));
    place.beta = true;
    assert_eq!(
        place.updates().0.download(&json!("0.3.0-beta.1"))["ok"],
        true
    );
}

#[test]
fn saves_nothing_without_a_downloads_or_desktop_folder() {
    let place = Place::new();
    fs::remove_dir(place.downloads()).unwrap();
    assert_eq!(error_of(place, "0.3.0"), "no_download_folder");
}

#[test]
fn takes_one_download_at_a_time() {
    let (go, gate) = mpsc::channel();
    let place = Place::new();
    *place.fake.hold.lock().unwrap() = Some(gate);
    let (updates, fake, _folder) = place.updates();
    let updates = Arc::new(updates);
    let first = updates.clone();
    let first_download = std::thread::spawn(move || first.download(&json!("0.3.0")));
    while fake.asked.lock().unwrap().is_empty() {
        std::thread::yield_now();
    }
    assert_eq!(updates.download(&json!("0.3.0"))["error"], "busy");
    go.send(()).unwrap();
    assert_eq!(first_download.join().unwrap()["error"], "network");
}

#[test]
fn follows_a_redirect_only_to_the_release_hosts() {
    let body = b"PK-zip".to_vec();
    let elsewhere = "https://objects.githubusercontent.com/a/b";
    let place = Place::new().release(&packaged("v0.3.0", &digest_of(&body), json!({})));
    let place = place
        .file("v0.3.0", Served::Moved(elsewhere))
        .at(elsewhere, Served::Body(200, body));
    assert_eq!(place.updates().0.download(&json!("0.3.0"))["ok"], true);
    for away in ["https://example.com/x.zip", "http://github.com/x.zip"] {
        let place = Place::new().release(&packaged("v0.3.0", &digest_of(b"x"), json!({})));
        assert_eq!(
            error_of(place.file("v0.3.0", Served::Moved(away)), "0.3.0"),
            "untrusted_redirect"
        );
    }
}

#[test]
fn answers_a_code_for_each_failure() {
    let a = format!("sha256:{}", "a".repeat(64));
    let cases = [
        (Served::Fails(Fault::Network), "network"),
        (Served::Fails(Fault::TimedOut), "timed_out"),
        (Served::Body(404, Vec::new()), "network"),
        (Served::Stalled, "timed_out"),
        (Served::Endless, "too_large"),
    ];
    for (served, code) in cases {
        let place = Place::new()
            .release(&packaged("v0.3.0", &a, json!({})))
            .file("v0.3.0", served);
        let (updates, _, folder) = place.updates();
        assert_eq!(updates.download(&json!("0.3.0"))["error"], code);
        assert!(saved_names(&folder).is_empty(), "{code}");
    }
}

#[test]
fn asks_the_releases_once_per_check() {
    let listed = json!([release("v0.4.0", json!({})), release("v0.3.0", json!({}))]);
    let list = Served::Body(200, serde_json::to_vec(&listed).unwrap());
    let place = Place::new().at(&format!("{RELEASES}?per_page=30"), list);
    let (updates, fake, _folder) = place.updates();
    assert_eq!(updates.latest().unwrap()["version"], "0.4.0");
    assert_eq!(fake.asked.lock().unwrap().len(), 1);
}

#[test]
fn fails_a_check_the_network_does_not_answer() {
    let place = Place::new().at(
        &format!("{RELEASES}?per_page=30"),
        Served::Body(403, Vec::new()),
    );
    assert!(place.updates().0.latest().is_err());
}
