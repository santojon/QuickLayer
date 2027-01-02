//! `quicklayer-backend`: the core's backend with this edition's updates, over the standard's
//! protocol.

use quicklayer_backend::last_input::System;
use quicklayer_backend::methods::{self, place_of};
use quicklayer_backend::values::Values;
use quicklayer_plugin_backend::download::Updates;
use quicklayer_plugin_backend::web::Https;
use shps_backend::{Backend, Context};

/// Whether the user asked for pre-releases, as the settings keep it now.
fn beta_wanted(values: &Values) -> bool {
    let saved = values.read("settings/values").unwrap_or_default();
    saved["betaChannel"] == true
}

fn updates(context: &Context) -> Updates {
    let values = Values::new(&context.settings_dir);
    let home = std::env::var("HOME").unwrap_or_default();
    let beta = Box::new(move || beta_wanted(&values));
    Updates::new(
        Box::new(Https::default()),
        context.plugin_dir.clone(),
        home,
        beta,
    )
}

fn main() {
    let context = Context::from_env().unwrap_or_else(|e| {
        eprintln!("quicklayer-backend: {e}");
        std::process::exit(2);
    });
    let mut backend = Backend::new();
    methods::register(&mut backend, place_of(&context), System);
    quicklayer_plugin_backend::register(&mut backend, updates(&context));
    backend.serve();
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn offers_pre_releases_only_to_who_saved_that_choice() {
        let dir = tempfile::tempdir().unwrap();
        let values = Values::new(dir.path());
        assert!(!beta_wanted(&values));
        for (saved, wanted) in [
            (json!(true), true),
            (json!(false), false),
            (json!("yes"), false),
        ] {
            let settings = json!({"betaChannel": saved});
            values.write("settings/values", &settings).unwrap();
            assert_eq!(beta_wanted(&values), wanted);
        }
        std::fs::write(dir.path().join("settings/values.json"), "{").unwrap();
        assert!(!beta_wanted(&values));
    }
}
