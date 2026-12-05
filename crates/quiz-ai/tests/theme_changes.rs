//! Changes to a design over MCP `save_theme` next to designs quiz files brought.
use quiz_ai::roots::{allow, Roots};
use quiz_ai::theme_design::save_theme;
use quiz_core::{ThemeManifest, ThemeSource};
use quiz_file::theme_package::{install_carried, installed, QUIZ_THEME_FOLDER, THEME_JSON};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n0000000000000000";

fn scratch(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("theme-changes-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    fs::canonicalize(dir).unwrap()
}

fn builtin() -> Vec<ThemeSource> {
    let base = concat!(env!("CARGO_MANIFEST_DIR"), "/../../app/src-tauri/themes");
    ["builtin.classic", "builtin.night"]
        .iter()
        .map(|id| {
            let json = fs::read_to_string(format!("{base}/{id}/theme.json")).unwrap();
            ThemeSource { manifest: ThemeManifest::from_json(&json).unwrap().0, root: format!("{base}/{id}/") }
        })
        .collect()
}

fn roots(dir: &Path) -> Roots {
    Roots::new(vec![allow(dir, &[]).unwrap()])
}

/// A quiz folder carrying the theme `json`, with a background.
fn quiz_root(dir: &Path, json: &str) -> PathBuf {
    let root = dir.join("quiz");
    let theme = root.join(QUIZ_THEME_FOLDER);
    fs::create_dir_all(theme.join("backgrounds")).unwrap();
    fs::write(theme.join("backgrounds/default.png"), PNG).unwrap();
    fs::write(theme.join(THEME_JSON), json).unwrap();
    root
}

/// The quizmaster's design "Sea", then a colleague's quiz brings their own "Sea" (another id).
/// The AI changes the quizmaster's design and gives its name again, as it is.
#[test]
fn a_change_keeping_the_name_is_not_refused_over_a_brought_namesake() {
    let dir = scratch("namesake");
    let themes = dir.join("themes");
    let mine = save_theme(&json!({ "name": "Sea" }), &roots(&dir), &builtin(), &themes, 1).unwrap();
    let theirs = json!({"format":1,"id":"custom.sea-00000099","version":"1.0.0","name":{"cs":"Sea","en":"Sea"},
        "backgrounds":{"default":"backgrounds/default.png"}}).to_string();
    let root = quiz_root(&dir, &theirs);
    install_carried(&root, Some("custom.sea-00000099"), &themes).unwrap();
    let changed = save_theme(&json!({ "id": mine.id, "name": "Sea", "colors": { "accent": "#123456" } }), &roots(&dir), &builtin(), &themes, 1);
    assert!(changed.is_ok(), "a change that keeps the design's own name was refused over it");
}

/// A newer app's design whose compact theme.json is within the limit installs from a quiz file,
/// and save_theme can change it though it would be too large written out readably.
#[test]
fn a_compact_manifest_near_its_limit_can_still_be_changed() {
    let dir = scratch("compact");
    let themes = dir.join("themes");
    let rows: Vec<Value> = (0..2500).map(|n| json!([n % 10, 1, 2])).collect();
    let theme = json!({"format":1,"id":"custom.wide-00000001","version":"1.0.0","name":{"cs":"Wide","en":"Wide"},
        "backgrounds":{"default":"backgrounds/default.png"}, "layoutGrid": rows});
    let compact = serde_json::to_string(&theme).unwrap();
    assert!(serde_json::to_string_pretty(&theme).unwrap().len() > quiz_core::MAX_THEME_JSON_BYTES);
    let root = quiz_root(&dir, &compact);
    install_carried(&root, Some("custom.wide-00000001"), &themes).unwrap();
    assert!(installed(&themes, "custom.wide-00000001").is_some());
    let changed = save_theme(&json!({ "id": "custom.wide-00000001", "colors": { "accent": "#123456" } }), &roots(&dir), &builtin(), &themes, 1);
    assert!(changed.is_ok(), "an installed design cannot be changed: its own theme.json written again is too large");
}

/// A Hangul filler shows nothing, so it neither makes a built-in theme's name new nor fills a blank name.
#[test]
fn a_design_named_like_a_builtin_or_blank_with_a_filler_is_refused() {
    let dir = scratch("filler");
    let themes = dir.join("themes");
    let builtin = builtin();
    assert!(save_theme(&json!({ "name": { "cs": "Noc", "en": "Night" } }), &roots(&dir), &builtin, &themes, 1).is_err());
    assert!(save_theme(&json!({ "name": { "cs": "Noc\u{3164}", "en": "Night\u{3164}" } }), &roots(&dir), &builtin, &themes, 2).is_err());
    assert!(save_theme(&json!({ "name": "\u{3164}" }), &roots(&dir), &builtin, &themes, 3).is_err());
    assert!(save_theme(&json!({ "name": "Moře" }), &roots(&dir), &builtin, &themes, 4).is_ok());
}
