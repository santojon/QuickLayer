//! The plugin's backend: the core's methods, with the update check and download, which only this
//! edition has.

pub mod download;
pub mod releases;
pub mod version;
pub mod web;

use std::sync::Arc;

use serde_json::Value;
use shps_backend::Backend;

use crate::download::Updates;

/// Adds `latest_release` and `download_release` over `updates`.
pub fn register(backend: &mut Backend, updates: Updates) {
    let updates = Arc::new(updates);
    let checking = updates.clone();
    backend.method("latest_release", move |_: Value| checking.latest());
    backend.method("download_release", move |args: Value| {
        Ok::<_, String>(updates.download(&args["version"]))
    });
}
