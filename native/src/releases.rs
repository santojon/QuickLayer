//! The plugin's releases as GitHub lists them: which one is offered on the user's channel, and the
//! package it ships.

use std::path::Path;

use serde_json::{Value, json};

use crate::version::{self, Version};

pub const RELEASES: &str = "https://api.github.com/repos/santojon/QuickLayer/releases";
const PAGE: &str = "https://github.com/santojon/QuickLayer/releases/tag/";
const DOWNLOADS: &str = "https://github.com/santojon/QuickLayer/releases/download/";

/// A tag or a file name: letters, digits and `._+-`, never starting with a dot, so no part of the
/// address is empty, `.` or `..`, and nothing percent-encoded reaches the server.
pub fn is_segment(text: &str) -> bool {
    let mut bytes = text.bytes();
    let first = bytes.next().is_some_and(|b| b.is_ascii_alphanumeric());
    first && bytes.all(|b| b.is_ascii_alphanumeric() || b"._+-".contains(&b))
}

fn tag_of(release: &Value) -> Option<Version> {
    version::parse(release.get("tag_name")?.as_str()?)
}

/// A published release, a pre-release only on the beta channel, with a version as its tag.
pub fn offered(release: &Value, beta: bool) -> bool {
    let shown = release.is_object() && release["draft"] != true;
    shown && (beta || release["prerelease"] != true) && tag_of(release).is_some()
}

/// The highest version among the releases offered; the first listed of two equal ones.
pub fn newest(releases: &Value, beta: bool) -> Option<&Value> {
    let offered = releases.as_array()?.iter().filter(|r| offered(r, beta));
    offered.reduce(|best, next| {
        if tag_of(next) > tag_of(best) {
            next
        } else {
            best
        }
    })
}

/// The tag and the name of one of this project's release files; `None` for any other address.
pub fn release_file(url: &str) -> Option<(&str, &str)> {
    let (tag, name) = url.strip_prefix(DOWNLOADS)?.split_once('/')?;
    (is_segment(tag) && is_segment(name)).then_some((tag, name))
}

fn own_package(asset: &Value, tag: &str) -> Option<Value> {
    let (url, name) = (
        asset["browser_download_url"].as_str()?,
        asset["name"].as_str()?,
    );
    let own = release_file(url) == Some((tag, name)) && name.to_lowercase().ends_with(".zip");
    let digest = asset["digest"].as_str().unwrap_or_default();
    own.then(|| json!({ "url": url, "name": name, "digest": digest }))
}

/// The release's first .zip among its files, at its own address under the release's tag, with
/// its digest as GitHub gives it ("" when it gives none).
pub fn package(release: &Value) -> Option<Value> {
    let tag = release["tag_name"].as_str()?;
    let assets = release["assets"].as_array()?;
    assets.iter().find_map(|asset| own_package(asset, tag))
}

/// The release as the panel shows it, while it is newer than the installed version.
pub fn found(release: Option<&Value>, current: &str) -> Option<Value> {
    let (release, mine) = (release?, version::parse(current)?);
    if tag_of(release)? <= mine {
        return None;
    }
    let tag = release["tag_name"].as_str()?;
    let mut shown =
        json!({ "version": tag.trim_start_matches('v'), "page": format!("{PAGE}{tag}") });
    if let Some(kept) = package(release) {
        shown["package"] = kept;
    }
    Some(shown)
}

/// The plugin's version, from the package.json in its folder; "" when it cannot be read.
pub fn installed(folder: &Path) -> String {
    let text = std::fs::read_to_string(folder.join("package.json")).unwrap_or_default();
    let manifest: Value = serde_json::from_str(&text).unwrap_or_default();
    manifest["version"].as_str().unwrap_or_default().to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn release(tag: &str, more: Value) -> Value {
        let mut out =
            json!({ "tag_name": tag, "draft": false, "prerelease": false, "body": "Notes" });
        out.as_object_mut()
            .unwrap()
            .extend(more.as_object().unwrap().clone());
        out
    }

    fn newest_tag(releases: &Value, beta: bool) -> Option<&str> {
        newest(releases, beta).and_then(|r| r["tag_name"].as_str())
    }

    #[test]
    fn offers_pre_releases_only_on_the_beta_channel() {
        let releases = json!([
            release("v1.1.0", json!({})),
            release("v1.2.0-beta.1", json!({"prerelease": true}))
        ]);
        assert_eq!(newest_tag(&releases, false), Some("v1.1.0"));
        assert_eq!(newest_tag(&releases, true), Some("v1.2.0-beta.1"));
    }

    #[test]
    fn leaves_out_drafts_and_tags_that_are_not_versions() {
        let releases = json!([
            release("v2.0.0", json!({"draft": true})),
            release("nightly", json!({})),
            "junk"
        ]);
        assert_eq!(newest_tag(&releases, true), None);
        assert_eq!(newest_tag(&json!({"message": "rate limited"}), true), None);
    }

    #[test]
    fn answers_only_a_version_newer_than_the_installed_one() {
        let newer = release("v1.2.0", json!({}));
        let page = "https://github.com/santojon/QuickLayer/releases/tag/v1.2.0";
        assert_eq!(
            found(Some(&newer), "1.1.0"),
            Some(json!({"version": "1.2.0", "page": page}))
        );
        assert_eq!(found(Some(&release("v1.1.0", json!({}))), "1.1.0"), None);
        assert_eq!(found(Some(&newer), ""), None);
    }

    #[test]
    fn takes_only_a_file_of_this_project_under_its_tag() {
        assert_eq!(
            release_file(&format!("{DOWNLOADS}v1.0.0/a.zip")),
            Some(("v1.0.0", "a.zip"))
        );
        let others = [
            "v1.0.0/../a.zip",
            "v1.0.0/.a.zip",
            "v1.0.0/a%2F.zip",
            "v1.0.0/a/b.zip",
        ];
        assert!(
            others
                .iter()
                .all(|o| release_file(&format!("{DOWNLOADS}{o}")).is_none())
        );
        assert!(release_file("https://example.com/v1.0.0/a.zip").is_none());
    }

    #[test]
    fn reads_the_installed_version_in_the_plugin_folder() {
        let folder = tempfile::tempdir().unwrap();
        assert_eq!(installed(folder.path()), "");
        std::fs::write(
            folder.path().join("package.json"),
            r#"{"version": "0.3.0"}"#,
        )
        .unwrap();
        assert_eq!(installed(folder.path()), "0.3.0");
    }
}
