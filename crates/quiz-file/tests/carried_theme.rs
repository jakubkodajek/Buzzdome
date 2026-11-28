//! A quiz saved again keeps the theme its file brought, though this app cannot read it.
use quiz_file::theme_package::{carried, install_carried, package_for};
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use zip::write::SimpleFileOptions;

fn scratch(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("carried-theme-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn quiz_json() -> String {
    serde_json::json!({"schemaVersion": quiz_core::SCHEMA_VERSION, "title": "T", "theme": "custom.sea-00000001",
        "slides": [{"id": "b", "type": "billboard", "title": "x"}]}).to_string()
}

/// A quiz file whose design this app cannot read, as a newer app may write.
fn newer_quiz_file(path: &std::path::Path, theme_json: &str) {
    let mut zip = zip::ZipWriter::new(fs::File::create(path).unwrap());
    let o = SimpleFileOptions::default();
    zip.start_file("quiz.json", o).unwrap();
    zip.write_all(quiz_json().as_bytes()).unwrap();
    zip.start_file("theme/theme.json", o).unwrap();
    zip.write_all(theme_json.as_bytes()).unwrap();
    zip.start_file("theme/backgrounds/default.png", o).unwrap();
    zip.write_all(b"\x89PNG\r\n\x1a\n0000").unwrap();
    zip.finish().unwrap();
}

fn check(name: &str, theme_json: &str) {
    let dir = scratch(name);
    let themes = dir.join("themes");
    let file = dir.join("newer.quiz");
    newer_quiz_file(&file, theme_json);
    // As Studio opens it, offers its design for installing and saves it again.
    let draft = dir.join("draft");
    let opened = quiz_file::open_into(&file, &draft).unwrap();
    assert!(carried(&draft).is_some(), "the draft holds the theme the file brought");
    assert!(!matches!(install_carried(&draft, opened.quiz.theme.as_deref(), &themes), Ok(Some(_))), "{name}: it does not install here");
    let theme = package_for(opened.quiz.theme.as_deref(), Some(&themes), &draft);
    quiz_file::save(&opened.quiz, &draft, &file, theme.as_deref()).unwrap();
    let again = dir.join("again");
    quiz_file::open_into(&file, &again).unwrap();
    let again = carried(&again).expect("saving the quiz dropped the design the file carried");
    assert_eq!(fs::read_to_string(again.join("theme.json")).unwrap(), theme_json, "{name}: as it came");
    assert!(again.join("backgrounds/default.png").is_file(), "{name}: with its files");
}

#[test]
fn a_newer_theme_format_is_kept_as_it_came() {
    check("format2", r#"{"format":2,"id":"custom.sea-00000001","version":"1.0.0","name":{"cs":"More","en":"Sea"},"backgrounds":{"default":"backgrounds/default.png"}}"#);
}

#[test]
fn a_theme_that_does_not_read_here_is_kept_as_it_came() {
    check("version4", r#"{"format":1,"id":"custom.sea-00000001","version":"1.0.0.1","name":{"cs":"More","en":"Sea"},"backgrounds":{"default":"backgrounds/default.png"}}"#);
}

/// A theme that cannot go as it came either, here too many files, never keeps the quiz from being saved.
#[test]
fn a_theme_too_large_to_keep_as_it_came_never_stops_a_save() {
    let dir = scratch("too-many");
    let file = dir.join("many.quiz");
    let mut zip = zip::ZipWriter::new(fs::File::create(&file).unwrap());
    let o = SimpleFileOptions::default();
    zip.start_file("quiz.json", o).unwrap();
    zip.write_all(quiz_json().as_bytes()).unwrap();
    zip.start_file("theme/theme.json", o).unwrap();
    zip.write_all(br#"{"format":2,"id":"custom.sea-00000001","version":"1.0.0","name":{"cs":"More","en":"Sea"}}"#).unwrap();
    for n in 0..1001 {
        zip.start_file(format!("theme/frames/{n}.png"), o).unwrap();
        zip.write_all(b"\x89PNG\r\n\x1a\n0000").unwrap();
    }
    zip.finish().unwrap();
    let draft = dir.join("draft");
    let opened = quiz_file::open_into(&file, &draft).unwrap();
    assert!(carried(&draft).is_some());
    let theme = package_for(opened.quiz.theme.as_deref(), Some(&dir.join("themes")), &draft);
    assert_eq!(theme, None);
    quiz_file::save(&opened.quiz, &draft, &file, theme.as_deref()).unwrap();
}
