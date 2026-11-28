//! Theme packages on disk (spec 5.2): a folder with `theme.json` and the
//! fonts and backgrounds it names (TH-3). The themes made on this computer
//! are installed as folders `<id>/` in the app's `THEMES_FOLDER` (TH-6); a
//! quiz file carries the theme it uses in its `QUIZ_THEME_FOLDER`, so the
//! quiz looks the same on another computer, where opening it installs the
//! theme (TH-1).

use crate::{leads_inside, remove_dir, sync_dir, unique_suffix, Context, FileAction, MediaSource, QuizFileError, INCOMING_PREFIX, TRASH_PREFIX};
use quiz_core::{
    is_portable_path, is_theme_id, resolve_themes, Ignored, MediaKind, Theme, ThemeError, ThemeManifest, ThemeSource, BUILTIN_PREFIX, FONT_EXTENSIONS,
    MAX_THEME_JSON_BYTES,
};
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

/// The manifest at the root of a theme package.
pub const THEME_JSON: &str = "theme.json";
/// The folder of the app's data that holds the installed themes (TH-6).
pub const THEMES_FOLDER: &str = "themes";
/// The folder of a quiz file that carries the quiz's theme.
pub const QUIZ_THEME_FOLDER: &str = "theme";
/// Largest font file of a theme, in bytes: a variable font with many
/// scripts stays far below it.
pub const MAX_FONT_BYTES: u64 = 10 << 20;
/// Largest background picture and video, in bytes (BG-2).
pub const MAX_BACKGROUND_PICTURE_BYTES: u64 = 20 << 20;
pub const MAX_BACKGROUND_VIDEO_BYTES: u64 = 200 << 20;
/// How old a folder an interrupted install left behind must be before it is
/// deleted: younger ones may be another process's install in progress.
const LEFTOVER_AGE: Duration = Duration::from_secs(60 * 60);

/// Why a theme package cannot be read, installed or removed. The wording is
/// for the log and for AI assistants.
#[derive(Debug, thiserror::Error)]
pub enum ThemePackageError {
    #[error(transparent)]
    File(#[from] QuizFileError),
    #[error("{THEME_JSON}: {0}")]
    Theme(#[from] ThemeError),
    #[error("the theme has no file {0}")]
    MissingFile(String),
    #[error("the theme's file {0} leads out of its folder")]
    LeadsOut(String),
    #[error("the theme's file {file} is larger than {} MB", limit >> 20)]
    TooLarge { file: String, limit: u64 },
    #[error("the theme in the folder {folder} has the id {id}, not the folder's name")]
    Misplaced { folder: String, id: String },
    #[error("no theme {0} was made on this computer")]
    NotInstalled(String),
}

type Result<T> = std::result::Result<T, ThemePackageError>;

/// A theme package read and checked: its manifest, and its files are there,
/// inside its folder and within their size limits (TH-3).
#[derive(Debug, Clone)]
pub struct Package {
    pub source: ThemeSource,
    /// What `theme.json` has that this app does not know (TH-5).
    pub ignored: Vec<Ignored>,
    pub folder: PathBuf,
}

/// Reads the theme package in `folder` and checks its files.
pub fn read_package(folder: &Path) -> Result<Package> {
    let path = folder.join(THEME_JSON);
    let mut json = String::new();
    File::open(&path)
        .and_then(|file| file.take(MAX_THEME_JSON_BYTES as u64 + 1).read_to_string(&mut json))
        .context(FileAction::Read, &path)?;
    let (manifest, ignored) = ThemeManifest::from_json(&json)?;
    for file in manifest.files() {
        check_file(folder, file)?;
    }
    let source = ThemeSource { manifest, root: folder_prefix(folder) };
    Ok(Package { source, ignored, folder: folder.to_path_buf() })
}

/// The folder `folder` as a theme's `root`: its path ending with a separator.
pub fn folder_prefix(folder: &Path) -> String {
    folder.join("").to_string_lossy().into_owned()
}

/// Checks the file `file` of the package in `folder`: there, inside it, and
/// not larger than files of its kind may be.
fn check_file(folder: &Path, file: &str) -> Result<()> {
    let path = folder.join(file);
    match leads_inside(&path, folder) {
        Ok(true) => {}
        Ok(false) => return Err(ThemePackageError::LeadsOut(file.into())),
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Err(ThemePackageError::MissingFile(file.into())),
        Err(e) => return Err(QuizFileError::Io { action: FileAction::Read, path, source: e }.into()),
    }
    let meta = fs::metadata(&path).context(FileAction::Read, &path)?;
    if !meta.is_file() {
        return Err(ThemePackageError::MissingFile(file.into()));
    }
    let limit = size_limit(file);
    if meta.len() > limit {
        return Err(ThemePackageError::TooLarge { file: file.into(), limit });
    }
    Ok(())
}

/// The largest a theme's file `file` may be, by its kind.
pub fn size_limit(file: &str) -> u64 {
    let extension = file.rsplit_once('.').map(|(_, extension)| extension.to_ascii_lowercase()).unwrap_or_default();
    if FONT_EXTENSIONS.contains(&extension.as_str()) {
        MAX_FONT_BYTES
    } else if MediaKind::of(file) == Some(MediaKind::Video) {
        MAX_BACKGROUND_VIDEO_BYTES
    } else {
        MAX_BACKGROUND_PICTURE_BYTES
    }
}

/// The themes a window can draw with: the app's own (`builtin`) and then the
/// ones installed in `folder`, by id, each with every value filled in
/// (`resolve_themes`); and, worded for the log, the packages left out.
#[derive(Debug, Clone)]
pub struct Installed {
    pub themes: Vec<Theme>,
    pub skipped: Vec<String>,
}

/// Reads every theme: the app's own and those installed in `folder` (none
/// when it does not exist). A broken package is left out on its own; only a
/// fault in the app's own themes is an error.
pub fn installed_themes(builtin: &[ThemeSource], folder: &Path) -> std::result::Result<Installed, ThemeError> {
    let mut skipped = Vec::new();
    let mut sources = Vec::new();
    for name in package_folders(folder) {
        let package = folder.join(&name);
        match read_package(&package) {
            Ok(read) if read.source.manifest.id == name => sources.push(read.source),
            Ok(read) => skipped.push(format!("{}: {}", package.display(), ThemePackageError::Misplaced { folder: name, id: read.source.manifest.id })),
            Err(e) => skipped.push(format!("{}: {e}", package.display())),
        }
    }
    let resolved = resolve_themes(builtin, &sources)?;
    skipped.extend(resolved.skipped.into_iter().map(|skip| format!("{}: {}", skip.root, skip.problem)));
    Ok(Installed { themes: resolved.themes, skipped })
}

/// The names of the package folders in `folder`, sorted; none when it
/// cannot be read. Folders starting with `.` are an install in progress.
fn package_folders(folder: &Path) -> Vec<String> {
    let Ok(entries) = fs::read_dir(folder) else { return Vec::new() };
    let mut names: Vec<String> = entries
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .filter_map(|entry| entry.file_name().to_str().map(str::to_owned))
        .filter(|name| !name.starts_with('.'))
        .collect();
    names.sort();
    names
}

/// The package folder of the theme `id` installed in `folder`; none for the
/// app's own themes, which ship with it, and for one not installed.
pub fn installed(folder: &Path, id: &str) -> Option<PathBuf> {
    let package = folder.join(id);
    (is_theme_id(id) && !id.starts_with(BUILTIN_PREFIX) && package.join(THEME_JSON).is_file()).then_some(package)
}

/// The theme package a quiz unpacked into `root` carries, if any.
pub fn carried(root: &Path) -> Option<PathBuf> {
    let package = root.join(QUIZ_THEME_FOLDER);
    package.join(THEME_JSON).is_file().then_some(package)
}

/// When `install` replaces a theme that is installed already.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Replace {
    /// Always: the quizmaster changed the theme.
    Always,
    /// Only by a higher version (TH-1): a quiz brought it.
    IfNewer,
}

/// What `install` did with a theme.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    /// It was not installed before.
    Added,
    /// It replaced the one installed.
    Updated,
    /// The one installed is as new or newer, and stays.
    Kept,
}

/// Installs the theme package in `package` into `folder`, as `<id>/`, with
/// only the files its manifest names; returns its id. An installed theme of
/// that id is replaced as `replace` says, once the new one is complete, so
/// a failure leaves the old one as it was. The app's own ids are refused.
pub fn install(package: &Path, folder: &Path, replace: Replace) -> Result<(String, Outcome)> {
    let read = read_package(package)?;
    let manifest = &read.source.manifest;
    let files = manifest.files().into_iter().map(|file| (file.to_string(), package.join(file))).collect::<Vec<_>>();
    let sources = files.iter().map(|(file, path)| (file.as_str(), MediaSource::File(path))).collect::<Vec<_>>();
    if replace == Replace::IfNewer {
        if let Some(installed) = installed(folder, &manifest.id).and_then(|installed| read_package(&installed).ok()) {
            if installed.source.manifest.version >= manifest.version {
                return Ok((manifest.id.clone(), Outcome::Kept));
            }
        }
    }
    let outcome = save_package(folder, manifest, &sources)?;
    Ok((manifest.id.clone(), outcome))
}

/// Writes a theme package into `folder` as `<id>/`: `manifest` as its
/// `theme.json`, and each of `files` at its path in the package, replacing
/// the theme of that id once the new package is complete and checked
/// (`read_package`). The app's own ids are refused.
pub fn save_package(folder: &Path, manifest: &ThemeManifest, files: &[(&str, MediaSource)]) -> Result<Outcome> {
    if manifest.id.starts_with(BUILTIN_PREFIX) {
        return Err(ThemeError::ReservedId(manifest.id.clone()).into());
    }
    fs::create_dir_all(folder).context(FileAction::CreateFolder, folder)?;
    remove_leftovers(folder);
    let incoming = folder.join(format!("{INCOMING_PREFIX}{}-{}", std::process::id(), unique_suffix()));
    let written = write_package(&incoming, manifest, files)
        .and_then(|()| read_package(&incoming))
        .and_then(|_| swap_in(&incoming, &folder.join(&manifest.id), folder));
    if written.is_err() {
        remove_dir(&incoming);
    }
    written
}

/// Writes `manifest` and `files` into the new folder `dest`.
fn write_package(dest: &Path, manifest: &ThemeManifest, files: &[(&str, MediaSource)]) -> Result<()> {
    fs::create_dir_all(dest).context(FileAction::CreateFolder, dest)?;
    for (file, source) in files {
        if !is_portable_path(file) || *file == THEME_JSON {
            return Err(ThemePackageError::LeadsOut((*file).to_string()));
        }
        source.write_to(dest, file)?;
    }
    let json = dest.join(THEME_JSON);
    fs::write(&json, manifest.to_json()).context(FileAction::Write, &json)?;
    File::open(&json).and_then(|file| file.sync_all()).context(FileAction::Write, &json)?;
    Ok(())
}

/// Puts the complete package `incoming` in the place of `dest`, which may
/// be there, in the folder `folder`: the old one is moved aside first, and
/// back when the new one cannot take its place.
fn swap_in(incoming: &Path, dest: &Path, folder: &Path) -> Result<Outcome> {
    let trash = folder.join(format!("{TRASH_PREFIX}{}-{}", std::process::id(), unique_suffix()));
    let had = fs::symlink_metadata(dest).is_ok();
    if had {
        fs::rename(dest, &trash).context(FileAction::Move, dest)?;
    }
    if let Err(e) = fs::rename(incoming, dest).context(FileAction::Move, dest) {
        if had {
            let _ = fs::rename(&trash, dest);
        }
        return Err(e.into());
    }
    remove_dir(&trash);
    sync_dir(folder)?;
    Ok(if had { Outcome::Updated } else { Outcome::Added })
}

/// Deletes the theme `id` installed in `folder`. The app's own themes
/// cannot be deleted.
pub fn remove(folder: &Path, id: &str) -> Result<()> {
    if id.starts_with(BUILTIN_PREFIX) {
        return Err(ThemeError::ReservedId(id.to_string()).into());
    }
    let package = installed(folder, id).ok_or_else(|| ThemePackageError::NotInstalled(id.to_string()))?;
    // Moved aside first, so a file still open on Windows leaves no half theme in the gallery.
    let trash = folder.join(format!("{TRASH_PREFIX}{}-{}", std::process::id(), unique_suffix()));
    fs::rename(&package, &trash).context(FileAction::Move, &package)?;
    remove_dir(&trash);
    Ok(sync_dir(folder)?)
}

/// Deletes what interrupted installs and deletions left in `folder`, once
/// they are old enough not to be another process's install in progress.
fn remove_leftovers(folder: &Path) {
    let Ok(entries) = fs::read_dir(folder) else { return };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let old = entry.metadata().and_then(|meta| meta.modified()).is_ok_and(|at| SystemTime::now().duration_since(at).is_ok_and(|age| age > LEFTOVER_AGE));
        if (name.starts_with(INCOMING_PREFIX) || name.starts_with(TRASH_PREFIX)) && old {
            remove_dir(&entry.path());
        }
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use quiz_core::DEFAULT_THEME_ID;

    pub(crate) fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("theme-package-{name}-{}-{}", std::process::id(), unique_suffix()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// The app's default theme, complete, as the app's own package.
    pub(crate) fn builtin() -> Vec<ThemeSource> {
        let colors: serde_json::Map<String, serde_json::Value> =
            quiz_core::theme::ColorKey::ALL.iter().map(|key| (key.name().into(), "#102030".into())).collect();
        let json = serde_json::json!({
            "format": 1, "id": DEFAULT_THEME_ID, "version": "1.0.0", "name": { "cs": "Klasický", "en": "Classic" },
            "colors": colors, "fonts": { "heading": "fonts/H.woff2", "body": "fonts/B.woff2" },
            "corners": "round", "headings": "asWritten", "backgrounds": { "default": "bg.svg" },
            "buzzerColors": { "ready": "#00ff00", "first": "#0000ff" }
        });
        vec![ThemeSource { manifest: ThemeManifest::from_json(&json.to_string()).unwrap().0, root: "/app/themes/builtin.classic/".into() }]
    }

    /// A theme `id` of `version` with its own default background.
    pub(crate) fn manifest(id: &str, version: &str) -> ThemeManifest {
        let json = serde_json::json!({
            "format": 1, "id": id, "version": version, "name": { "cs": "Les", "en": "Forest" },
            "colors": { "accent": "#ff8800" }, "backgrounds": { "default": "backgrounds/forest.png" }
        });
        ThemeManifest::from_json(&json.to_string()).unwrap().0
    }

    const PICTURE: &[u8] = b"\x89PNG\r\n\x1a\nforest";

    pub(crate) fn saved(folder: &Path, id: &str, version: &str) -> PathBuf {
        let picture = MediaSource::Bytes { name: "forest.png", bytes: PICTURE };
        save_package(folder, &manifest(id, version), &[("backgrounds/forest.png", picture)]).unwrap();
        folder.join(id)
    }

    #[test]
    fn a_saved_theme_is_listed_after_the_apps_own_with_its_files() {
        let folder = temp("saved");
        let package = saved(&folder, "custom.forest-1", "1.0.0");
        assert_eq!(fs::read(package.join("backgrounds/forest.png")).unwrap(), PICTURE);
        let all = installed_themes(&builtin(), &folder).unwrap();
        assert!(all.skipped.is_empty(), "{:?}", all.skipped);
        let ids: Vec<&str> = all.themes.iter().map(|theme| theme.id.as_str()).collect();
        assert_eq!(ids, [DEFAULT_THEME_ID, "custom.forest-1"]);
        let forest = &all.themes[1];
        assert_eq!(forest.colors.accent, "#ff8800");
        assert_eq!(forest.colors.text, "#102030", "the rest comes from the default theme");
        assert_eq!(forest.backgrounds.question.root, folder_prefix(&package));
        assert_eq!(forest.fonts.heading.root, "/app/themes/builtin.classic/");
        assert_eq!(installed(&folder, "custom.forest-1"), Some(package));
        assert_eq!(installed(&folder, DEFAULT_THEME_ID), None);
    }

    #[test]
    fn a_broken_package_is_left_out_alone() {
        let folder = temp("broken");
        saved(&folder, "custom.forest-1", "1.0.0");
        let missing = saved(&folder, "custom.gone-1", "1.0.0");
        fs::remove_file(missing.join("backgrounds/forest.png")).unwrap();
        let elsewhere = saved(&folder, "custom.moved-1", "1.0.0");
        fs::rename(elsewhere, folder.join("custom.other-1")).unwrap();
        fs::create_dir_all(folder.join(".incoming-1-2")).unwrap();
        let all = installed_themes(&builtin(), &folder).unwrap();
        let ids: Vec<&str> = all.themes.iter().map(|theme| theme.id.as_str()).collect();
        assert_eq!(ids, [DEFAULT_THEME_ID, "custom.forest-1"]);
        assert_eq!(all.skipped.len(), 2, "{:?}", all.skipped);
        assert!(all.skipped[0].contains("no file backgrounds/forest.png"), "{:?}", all.skipped);
        assert!(all.skipped[1].contains("not the folder's name"), "{:?}", all.skipped);
    }

    #[test]
    fn a_missing_themes_folder_has_only_the_apps_own() {
        assert_eq!(installed_themes(&builtin(), &temp("none").join("themes")).unwrap().themes.len(), 1);
    }

    #[test]
    fn a_quiz_brings_a_theme_only_when_it_is_newer() {
        let (from, to) = (temp("from"), temp("to"));
        let package = saved(&from, "custom.forest-1", "1.0.2");
        // Files the manifest does not name stay behind.
        fs::write(package.join("notes.txt"), "x").unwrap();
        assert_eq!(install(&package, &to, Replace::IfNewer).unwrap(), ("custom.forest-1".into(), Outcome::Added));
        assert!(!to.join("custom.forest-1/notes.txt").exists());
        assert_eq!(install(&package, &to, Replace::IfNewer).unwrap().1, Outcome::Kept);
        saved(&from, "custom.forest-1", "1.0.1");
        assert_eq!(install(&package, &to, Replace::IfNewer).unwrap().1, Outcome::Kept, "an older one never replaces it");
        assert_eq!(read_package(&to.join("custom.forest-1")).unwrap().source.manifest.version, [1, 0, 2]);
        saved(&from, "custom.forest-1", "1.1.0");
        assert_eq!(install(&package, &to, Replace::IfNewer).unwrap().1, Outcome::Updated);
        assert_eq!(read_package(&to.join("custom.forest-1")).unwrap().source.manifest.version, [1, 1, 0]);
        assert_eq!(install(&package, &to, Replace::Always).unwrap().1, Outcome::Updated);
    }

    #[test]
    fn the_apps_own_ids_are_never_written_or_deleted() {
        let folder = temp("reserved");
        let picture = MediaSource::Bytes { name: "forest.png", bytes: PICTURE };
        let taken = save_package(&folder, &manifest("builtin.forest", "1.0.0"), &[("backgrounds/forest.png", picture)]);
        assert!(matches!(taken, Err(ThemePackageError::Theme(ThemeError::ReservedId(_)))), "{taken:?}");
        assert!(matches!(remove(&folder, DEFAULT_THEME_ID), Err(ThemePackageError::Theme(ThemeError::ReservedId(_)))));
    }

    #[test]
    fn a_package_missing_a_file_is_not_written() {
        let folder = temp("incomplete");
        let failed = save_package(&folder, &manifest("custom.forest-1", "1.0.0"), &[]);
        assert!(matches!(failed, Err(ThemePackageError::MissingFile(_))), "{failed:?}");
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 0, "nothing is left behind");
        let outside = MediaSource::Bytes { name: "x.png", bytes: PICTURE };
        let failed = save_package(&folder, &manifest("custom.forest-1", "1.0.0"), &[("../x.png", outside)]);
        assert!(matches!(failed, Err(ThemePackageError::LeadsOut(_))), "{failed:?}");
    }

    #[test]
    fn a_file_too_large_for_its_kind_is_refused() {
        assert_eq!(size_limit("fonts/A.WOFF2"), MAX_FONT_BYTES);
        assert_eq!(size_limit("backgrounds/a.mp4"), MAX_BACKGROUND_VIDEO_BYTES);
        assert_eq!(size_limit("backgrounds/a.svg"), MAX_BACKGROUND_PICTURE_BYTES);
        let folder = temp("large");
        let package = saved(&folder, "custom.forest-1", "1.0.0");
        File::options().write(true).open(package.join("backgrounds/forest.png")).unwrap().set_len(MAX_BACKGROUND_PICTURE_BYTES + 1).unwrap();
        assert!(matches!(read_package(&package), Err(ThemePackageError::TooLarge { .. })));
    }

    #[test]
    fn a_deleted_theme_is_gone() {
        let folder = temp("delete");
        saved(&folder, "custom.forest-1", "1.0.0");
        remove(&folder, "custom.forest-1").unwrap();
        assert_eq!(installed_themes(&builtin(), &folder).unwrap().themes.len(), 1);
        assert!(matches!(remove(&folder, "custom.forest-1"), Err(ThemePackageError::NotInstalled(_))));
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 0);
    }
}
