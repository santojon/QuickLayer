//! The update check, asked only when the user's check is on, and the download of a release's
//! package: the release asked for again by its tag, offered on the user's channel and newer than
//! the installed version, its package's name and digest taken from that answer, one download at a
//! time, the file kept once its SHA-256 matches.

use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use quicklayer_backend::home::free_path;
use quicklayer_backend::values::hex;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tempfile::NamedTempFile;

use crate::releases::{RELEASES, found, installed, is_segment, newest, offered, package};
use crate::version;
use crate::web::{Answer, Fault, Times, Web, fault_of};

/// A slow or silent network ends the check; the next one asks again.
const ASK: Duration = Duration::from_secs(5);
/// Thirty releases' notes stay far below this.
const MAX_BODY: u64 = 1024 * 1024;
const RELEASES_JSON: &str = "application/vnd.github+json";
const FILE: &str = "application/octet-stream";
/// The hosts a release file comes from; the download and each of its redirects stay on them.
const FILE_HOSTS: [&str; 3] = [
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
];
/// The whole download ends within this, inside the frontend's thirty-second limit for a call, so
/// the panel never says nothing was saved while a file is still on its way.
const DOWNLOAD: Duration = Duration::from_secs(25);
/// The most each lookup, connection or read may take of the time left.
const EACH: Duration = Duration::from_secs(10);
const MAX_PACKAGE: u64 = 64 * 1024 * 1024;
const PIECE: usize = 65536;
const MAX_REDIRECTS: usize = 10;

/// A download that saved nothing, by the code the panel tells it by.
#[derive(Debug, PartialEq, Eq)]
enum Failed {
    Code(&'static str),
    TimedOut,
    Network,
    Disk,
    Other,
}

impl From<Fault> for Failed {
    fn from(fault: Fault) -> Self {
        match fault {
            Fault::TimedOut => Failed::TimedOut,
            Fault::Network => Failed::Network,
        }
    }
}

impl Failed {
    fn code(&self) -> &'static str {
        match self {
            Failed::Code(code) => code,
            Failed::TimedOut => "timed_out",
            Failed::Network => "network",
            Failed::Disk => "not_saved",
            Failed::Other => "failed",
        }
    }
}

fn on_disk(_: io::Error) -> Failed {
    Failed::Disk
}

/// The time a download has left.
struct Deadline(Instant);

impl Deadline {
    fn after(time: Duration) -> Self {
        Self(Instant::now() + time)
    }

    /// The time the next lookup, connection or read may take; timed out once none is left.
    fn left(&self) -> Result<Times, Failed> {
        let whole = self.0.saturating_duration_since(Instant::now());
        if whole.is_zero() {
            return Err(Failed::TimedOut);
        }
        Ok(Times {
            whole,
            each: whole.min(EACH),
        })
    }
}

fn answered(answer: Answer) -> Result<Value, String> {
    if !(200..300).contains(&answer.status) {
        return Err(format!("the releases' answer is HTTP {}", answer.status));
    }
    let mut body = Vec::new();
    let read = answer.body.take(MAX_BODY + 1).read_to_end(&mut body);
    read.map_err(|e| e.to_string())?;
    if body.len() as u64 > MAX_BODY {
        return Err("the releases' answer is larger than any list of releases".into());
    }
    serde_json::from_slice(&body).map_err(|e| e.to_string())
}

/// The hex SHA-256 a release's digest names.
fn expected(digest: &str) -> Result<String, Failed> {
    let text = digest.trim().to_lowercase();
    let hex = text.strip_prefix("sha256:").unwrap_or_default();
    let named = hex.len() == 64 && hex.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'));
    match (text.is_empty(), named) {
        (true, _) => Err(Failed::Code("digest_missing")),
        (false, false) => Err(Failed::Code("digest_unsupported")),
        (false, true) => Ok(hex.to_owned()),
    }
}

fn version_asked(version: &Value) -> Result<&str, Failed> {
    let text = version.as_str().unwrap_or_default();
    let fits = is_segment(&format!("v{text}")) && !text.starts_with('v');
    let known = fits && version::parse(text).is_some();
    known.then_some(text).ok_or(Failed::Code("bad_version"))
}

/// The release's package, while the release is offered on the user's channel and newer than the
/// installed version.
fn chosen(release: &Value, beta: bool, mine: &str) -> Result<Value, Failed> {
    if !offered(release, beta) {
        return Err(Failed::Code("not_offered"));
    }
    let mine = version::parse(mine).ok_or(Failed::Code("version_unknown"))?;
    if version::parse(release["tag_name"].as_str().unwrap_or_default()) <= Some(mine) {
        return Err(Failed::Code("version_not_newer"));
    }
    package(release).ok_or(Failed::Code("no_package"))
}

/// Downloads, else the desktop; never the home folder itself.
fn download_folder(home: &str) -> Option<PathBuf> {
    let folders = ["Downloads", "Desktop"].map(|name| Path::new(home).join(name));
    folders.into_iter().find(|folder| folder.is_dir())
}

fn host_of(url: &str) -> Option<&str> {
    let rest = url.strip_prefix("https://")?;
    rest.split(['/', '?', '#']).next()
}

/// Where a redirect leads, while it stays on a release file's host over HTTPS.
fn moved(from: &str, location: Option<&str>) -> Result<String, Failed> {
    let location = location.ok_or(Failed::Network)?;
    let target = match location.strip_prefix('/') {
        Some(path) if !path.starts_with('/') => {
            format!("https://{}/{path}", host_of(from).unwrap_or_default())
        }
        _ => location.to_owned(),
    };
    let host = host_of(&target).map(str::to_lowercase).unwrap_or_default();
    let trusted = FILE_HOSTS.contains(&host.as_str());
    trusted
        .then_some(target)
        .ok_or(Failed::Code("untrusted_redirect"))
}

fn is_redirect(status: u16) -> bool {
    matches!(status, 301 | 302 | 303 | 307 | 308)
}

/// The file's body, after the redirects to the release hosts, while the download has time.
fn followed(web: &dyn Web, url: &str, deadline: &Deadline) -> Result<Box<dyn Read + Send>, Failed> {
    let mut url = url.to_owned();
    for _ in 0..=MAX_REDIRECTS {
        let answer = web.get(&url, FILE, deadline.left()?)?;
        if !is_redirect(answer.status) {
            let ok = (200..300).contains(&answer.status);
            return ok.then_some(answer.body).ok_or(Failed::Network);
        }
        url = moved(&url, answer.location.as_deref())?;
        deadline.left()?;
    }
    Err(Failed::Network)
}

/// Writes the body to `out` and gives its SHA-256, within the size cap and the deadline.
fn stream(
    mut body: impl Read,
    out: &mut impl Write,
    deadline: &Deadline,
) -> Result<String, Failed> {
    let (mut digest, mut total, mut piece) = (Sha256::new(), 0u64, vec![0; PIECE]);
    loop {
        deadline.left()?;
        let read = body
            .read(&mut piece)
            .map_err(|e| Failed::from(fault_of(&e)))?;
        if read == 0 {
            return Ok(hex(&digest.finalize()));
        }
        total += read as u64;
        if total > MAX_PACKAGE {
            return Err(Failed::Code("too_large"));
        }
        digest.update(&piece[..read]);
        out.write_all(&piece[..read]).map_err(on_disk)?;
    }
}

/// Equal digests, compared in a time that does not tell how much of them matched.
fn same(a: &str, b: &str) -> bool {
    let differ = a
        .bytes()
        .zip(b.bytes())
        .fold(0, |all, (x, y)| all | (x ^ y));
    a.len() == b.len() && differ == 0
}

/// Moves the checked file to a free name; the name claimed is let go if the move fails.
fn kept(part: NamedTempFile, folder: &Path, name: &str) -> Result<PathBuf, Failed> {
    let path = free_path(folder, name).map_err(on_disk)?;
    part.persist(&path).map_err(|_| {
        let _ = std::fs::remove_file(&path);
        Failed::Disk
    })?;
    Ok(path)
}

/// Where the updates are asked, what is installed, and on which channel.
pub struct Updates {
    pub web: Box<dyn Web>,
    pub plugin: PathBuf,
    pub home: String,
    pub beta: Box<dyn Fn() -> bool + Send + Sync>,
    one: Mutex<()>,
}

impl Updates {
    pub fn new(
        web: Box<dyn Web>,
        plugin: PathBuf,
        home: String,
        beta: Box<dyn Fn() -> bool + Send + Sync>,
    ) -> Self {
        Self {
            web,
            plugin,
            home,
            beta,
            one: Mutex::new(()),
        }
    }

    fn ask(&self, url: &str, time: Duration) -> Result<Value, String> {
        let times = Times {
            whole: time,
            each: time,
        };
        let answer = self
            .web
            .get(url, RELEASES_JSON, times)
            .map_err(|f| format!("{f:?}"))?;
        answered(answer)
    }

    /// The newest release above the installed version, or null.
    pub fn latest(&self) -> Result<Value, String> {
        let releases = self.ask(&format!("{RELEASES}?per_page=30"), ASK)?;
        let shown = found(newest(&releases, (self.beta)()), &installed(&self.plugin));
        Ok(shown.unwrap_or(Value::Null))
    }

    fn release_at(&self, version: &str, deadline: &Deadline) -> Result<Value, Failed> {
        let time = deadline.left()?.each.min(ASK);
        let url = format!("{RELEASES}/tags/v{version}");
        let answer = self.web.get(
            &url,
            RELEASES_JSON,
            Times {
                whole: time,
                each: time,
            },
        )?;
        if !(200..300).contains(&answer.status) {
            return Err(Failed::Network);
        }
        answered(answer).map_err(|_| Failed::Other)
    }

    fn fetched(&self, file: &Value, folder: &Path, deadline: &Deadline) -> Result<PathBuf, Failed> {
        let sha256 = expected(file["digest"].as_str().unwrap_or_default())?;
        let name = file["name"].as_str().unwrap_or_default();
        let prefix = format!("{name}.");
        let mut builder = tempfile::Builder::new();
        let mut part = (builder.prefix(&prefix).suffix(".part"))
            .tempfile_in(folder)
            .map_err(on_disk)?;
        let body = followed(
            self.web.as_ref(),
            file["url"].as_str().unwrap_or_default(),
            deadline,
        )?;
        let got = stream(body, part.as_file_mut(), deadline)?;
        if !same(&got, &sha256) {
            return Err(Failed::Code("digest_mismatch"));
        }
        kept(part, folder, name)
    }

    fn saved(&self, version: &Value) -> Result<PathBuf, Failed> {
        let folder = download_folder(&self.home).ok_or(Failed::Code("no_download_folder"))?;
        let deadline = Deadline::after(DOWNLOAD);
        let release = self.release_at(version_asked(version)?, &deadline)?;
        let file = chosen(&release, (self.beta)(), &installed(&self.plugin))?;
        self.fetched(&file, &folder, &deadline)
    }

    /// Saves the package of a newer release offered on the channel in Downloads; the answer says
    /// where, or why not.
    pub fn download(&self, version: &Value) -> Value {
        let Ok(_one) = self.one.try_lock() else {
            return json!({ "ok": false, "error": "busy" });
        };
        match self.saved(version) {
            Ok(path) => json!({ "ok": true, "path": path.to_string_lossy() }),
            Err(failed) => json!({ "ok": false, "error": failed.code() }),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn follows_a_redirect_only_to_the_release_hosts() {
        let from = "https://github.com/santojon/QuickLayer/releases/download/v1.0.0/a.zip";
        let away = moved(from, Some("https://objects.githubusercontent.com/x"));
        assert_eq!(away, Ok("https://objects.githubusercontent.com/x".into()));
        assert_eq!(moved(from, Some("/x")), Ok("https://github.com/x".into()));
        let others = [
            "//example.com/x",
            "http://github.com/x",
            "https://github.com.example/x",
        ];
        let refused = others.iter().all(|o| moved(from, Some(o)).is_err());
        assert!(refused && moved(from, Some("https://user@github.com/x")).is_err());
    }

    #[test]
    fn takes_only_a_sha256_digest() {
        let hex = "a".repeat(64);
        assert_eq!(
            expected(&format!(" SHA256:{} ", hex.to_uppercase())),
            Ok(hex)
        );
        assert_eq!(expected(""), Err(Failed::Code("digest_missing")));
        assert_eq!(
            expected("sha256:abc"),
            Err(Failed::Code("digest_unsupported"))
        );
    }

    #[test]
    fn starts_nothing_once_the_time_is_up() {
        assert!(Deadline::after(Duration::ZERO).left().is_err());
        assert_eq!(Deadline::after(DOWNLOAD).left().map(|t| t.each), Ok(EACH));
    }
}
