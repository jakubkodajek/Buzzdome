//! Theme packages on disk (spec 5.2): a folder with `theme.json` and the
//! fonts and backgrounds it names (TH-3). The themes made on this computer
//! are installed as folders `<id>/` in the app's `THEMES_FOLDER` (TH-6); a
//! quiz file carries the theme it uses in its `QUIZ_THEME_FOLDER`, so the
//! quiz looks the same on another computer, where opening it installs the
//! theme (TH-1).
//!
//! The app and the MCP server (another process) both write the themes
//! folder, so every change holds the folder's lock file (`LOCK_FILE`)
//! exclusively (`update`) and every read holds it shared: a reader never
//! sees a theme halfway through being replaced, and two changes of one
//! theme happen one after the other.

use crate::{aside_name, leads_inside, remove_dir, sync_dir, Context, FileAction, MediaSource, QuizFileError, INCOMING_PREFIX, TRASH_PREFIX};
use quiz_core::{
    extension, is_portable_path, is_theme_id, resolve_themes, Ignored, MediaKind, Theme, ThemeError, ThemeManifest, ThemeSource, BUILTIN_PREFIX,
    FONT_EXTENSIONS, MAX_THEME_JSON_BYTES,
};
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};

/// The manifest at the root of a theme package.
pub const THEME_JSON: &str = "theme.json";
/// The folder of the app's data that holds the installed themes (TH-6).
pub const THEMES_FOLDER: &str = "themes";
/// The folder of a quiz file that carries the quiz's theme.
pub const QUIZ_THEME_FOLDER: &str = "theme";
/// The lock file of the themes folder.
const LOCK_FILE: &str = ".lock";
/// Largest font file of a theme, in bytes: a variable font with many
/// scripts stays far below it.
pub const MAX_FONT_BYTES: u64 = 10 << 20;
/// Largest background picture and video, in bytes (BG-2).
pub const MAX_BACKGROUND_PICTURE_BYTES: u64 = 20 << 20;
pub const MAX_BACKGROUND_VIDEO_BYTES: u64 = 200 << 20;
/// Largest theme package, its files together, in bytes: a video for each
/// of two screens and pictures for the rest. Every quiz that brings a theme
/// keeps it on the disk the show's journal is written to.
pub const MAX_PACKAGE_BYTES: u64 = 512 << 20;
/// Between a theme's id and the rest of the name of its folder set aside
/// while it is replaced, so an interrupted replacement can be undone.
const ASIDE_ID_END: char = '~';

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
    #[error("the theme's files are larger than {} MB together", MAX_PACKAGE_BYTES >> 20)]
    PackageTooLarge,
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
    /// `theme.json` as written, with what this app does not know.
    pub json: String,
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
    let mut total = 0;
    for file in manifest.files() {
        total += check_file(folder, file)?;
    }
    if total > MAX_PACKAGE_BYTES {
        return Err(ThemePackageError::PackageTooLarge);
    }
    let source = ThemeSource { manifest, root: folder_prefix(folder) };
    Ok(Package { source, ignored, json, folder: folder.to_path_buf() })
}

/// The folder `folder` as a theme's `root`: its path ending with a separator.
pub fn folder_prefix(folder: &Path) -> String {
    folder.join("").to_string_lossy().into_owned()
}

/// Checks the file `file` of the package in `folder`: there, inside it, and
/// not larger than files of its kind may be. Returns its size.
fn check_file(folder: &Path, file: &str) -> Result<u64> {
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
    Ok(meta.len())
}

/// The largest a theme's file `file` may be, by its kind.
pub fn size_limit(file: &str) -> u64 {
    if FONT_EXTENSIONS.contains(&extension(file).as_str()) {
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
    let _shared = FolderLock::shared(folder);
    read_installed(builtin, folder)
}

fn read_installed(builtin: &[ThemeSource], folder: &Path) -> std::result::Result<Installed, ThemeError> {
    let mut skipped = Vec::new();
    let mut sources = Vec::new();
    for name in package_folders(folder) {
        match read_installed_package(folder, &name) {
            Ok(read) => sources.push(read.source),
            Err(e) => skipped.push(format!("{}: {e}", folder.join(&name).display())),
        }
    }
    let resolved = resolve_themes(builtin, &sources)?;
    skipped.extend(resolved.skipped.into_iter().map(|skip| format!("{}: {}", skip.root, skip.problem)));
    Ok(Installed { themes: resolved.themes, skipped })
}

/// The package installed as `folder/<id>`, checked, with `id` as its id.
fn read_installed_package(folder: &Path, id: &str) -> Result<Package> {
    let read = read_package(&folder.join(id))?;
    if read.source.manifest.id != id {
        return Err(ThemePackageError::Misplaced { folder: id.to_string(), id: read.source.manifest.id });
    }
    Ok(read)
}

/// The names of the package folders in `folder`, sorted; none when it
/// cannot be read. Names starting with `.` are the lock file, and folders
/// being written or set aside.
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

/// The package folder of the theme `id` installed in `folder`, when it is
/// a theme made on this computer whose package reads; none for the app's
/// own themes, which ship with it.
pub fn installed(folder: &Path, id: &str) -> Option<PathBuf> {
    let _shared = FolderLock::shared(folder);
    installed_unlocked(folder, id)
}

fn installed_unlocked(folder: &Path, id: &str) -> Option<PathBuf> {
    if !is_theme_id(id) || id.starts_with(BUILTIN_PREFIX) {
        return None;
    }
    read_installed_package(folder, id).ok().map(|read| read.folder)
}

/// The theme package a quiz unpacked into `root` carries, if any.
pub fn carried(root: &Path) -> Option<PathBuf> {
    let package = root.join(QUIZ_THEME_FOLDER);
    package.join(THEME_JSON).is_file().then_some(package)
}

/// The theme package a quiz file of a quiz in the theme `id` carries: the
/// one installed in `folder`, else the one the quiz brought, unpacked in
/// `root`, when it is that theme and reads. So saving a quiz again never
/// drops the theme it came with, even where it is not installed.
pub fn package_for(id: Option<&str>, folder: Option<&Path>, root: &Path) -> Option<PathBuf> {
    let id = id?;
    folder.and_then(|folder| installed(folder, id)).or_else(|| {
        let brought = carried(root)?;
        (read_package(&brought).ok()?.source.manifest.id == id && !id.starts_with(BUILTIN_PREFIX)).then_some(brought)
    })
}

/// When a theme replaces one installed already.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Replace {
    /// Always: the quizmaster changed the theme.
    Always,
    /// Only by a higher version (TH-1): a quiz brought it.
    IfNewer,
}

/// What became of a theme.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    /// It was not installed before.
    Added,
    /// It replaced the one installed.
    Updated,
    /// The one installed is as new or newer, and stays.
    Kept,
}

/// Installs the theme a quiz unpacked into `root` carries into `folder`,
/// when it is the quiz's theme `quiz_theme` (a quiz brings no other), unless
/// one as new is installed (TH-1). Its `theme.json` is copied as it is, so a
/// newer app's keys stay (TH-5), with the files it names. None when the quiz
/// carries no theme of its own.
pub fn install_carried(root: &Path, quiz_theme: Option<&str>, folder: &Path) -> Result<Option<(String, Outcome)>> {
    let Some(package) = carried(root) else { return Ok(None) };
    let read = read_package(&package)?;
    let id = read.source.manifest.id.clone();
    if quiz_theme != Some(id.as_str()) {
        return Ok(None);
    }
    let outcome = update(folder, |locked| locked.install(&read, Replace::IfNewer))?;
    Ok(Some((id, outcome)))
}

/// Deletes the theme `id` installed in `folder`. The app's own themes
/// cannot be deleted.
pub fn remove(folder: &Path, id: &str) -> Result<()> {
    if id.starts_with(BUILTIN_PREFIX) {
        return Err(ThemeError::ReservedId(id.to_string()).into());
    }
    update(folder, |locked| {
        let package = installed_unlocked(folder, id).ok_or_else(|| ThemePackageError::NotInstalled(id.to_string()))?;
        // Moved aside first, so a file still open on Windows leaves no half theme in the gallery.
        let trash = locked.aside(TRASH_PREFIX, "");
        fs::rename(&package, &trash).context(FileAction::Move, &package)?;
        remove_dir(&trash);
        Ok(sync_dir(folder)?)
    })
}

/// Changes the themes folder `folder` (made if missing) while holding its
/// lock, after mending what an interrupted change left (`Locked::tidy`).
pub fn update<T>(folder: &Path, change: impl FnOnce(&Locked) -> Result<T>) -> Result<T> {
    fs::create_dir_all(folder).context(FileAction::CreateFolder, folder)?;
    let lock = FolderLock::exclusive(folder)?;
    let locked = Locked { folder, _lock: lock };
    locked.tidy();
    change(&locked)
}

/// The themes folder, held for a change (`update`).
pub struct Locked<'a> {
    folder: &'a Path,
    _lock: FolderLock,
}

impl Locked<'_> {
    /// Every theme, as `installed_themes` reads them.
    pub fn themes(&self, builtin: &[ThemeSource]) -> std::result::Result<Installed, ThemeError> {
        read_installed(builtin, self.folder)
    }

    /// The installed package of the theme `id` made on this computer.
    pub fn package(&self, id: &str) -> Result<Package> {
        if id.starts_with(BUILTIN_PREFIX) {
            return Err(ThemeError::ReservedId(id.to_string()).into());
        }
        if !is_theme_id(id) {
            return Err(ThemePackageError::NotInstalled(id.to_string()));
        }
        read_installed_package(self.folder, id).map_err(|e| match e {
            ThemePackageError::File(QuizFileError::Io { source, .. }) if source.kind() == io::ErrorKind::NotFound => ThemePackageError::NotInstalled(id.to_string()),
            e => e,
        })
    }

    /// Installs the checked package `read`, replacing the theme of its id as
    /// `replace` says.
    fn install(&self, read: &Package, replace: Replace) -> Result<Outcome> {
        let manifest = &read.source.manifest;
        if replace == Replace::IfNewer {
            if let Ok(installed) = read_installed_package(self.folder, &manifest.id) {
                if installed.source.manifest.version >= manifest.version {
                    return Ok(Outcome::Kept);
                }
            }
        }
        let files: Vec<(String, PathBuf)> = manifest.files().into_iter().map(|file| (file.to_string(), read.folder.join(file))).collect();
        let sources: Vec<(&str, MediaSource)> = files.iter().map(|(file, path)| (file.as_str(), MediaSource::File(path))).collect();
        self.save(&read.json, &sources)
    }

    /// Writes a theme package: `json` as its `theme.json` and each of
    /// `files` at its path in the package (files the manifest does not name
    /// may be among them), replacing the theme of its id once the new
    /// package is complete and checked (`read_package`). The app's own ids
    /// are refused.
    pub fn save(&self, json: &str, files: &[(&str, MediaSource)]) -> Result<Outcome> {
        let (manifest, _) = ThemeManifest::from_json(json)?;
        if manifest.id.starts_with(BUILTIN_PREFIX) {
            return Err(ThemeError::ReservedId(manifest.id).into());
        }
        let incoming = self.aside(INCOMING_PREFIX, "");
        let written = write_package(&incoming, json, files).and_then(|()| read_package(&incoming)).and_then(|_| self.swap_in(&incoming, &manifest.id));
        if written.is_err() {
            remove_dir(&incoming);
        }
        written
    }

    /// A free path in the folder for a folder being written or set aside.
    fn aside(&self, prefix: &str, tag: &str) -> PathBuf {
        self.folder.join(aside_name(prefix, tag))
    }

    /// Puts the complete package `incoming` in the place of the theme `id`,
    /// which may be there: the old one is moved aside first, named after its
    /// id so that `tidy` puts it back if the change stops halfway, and back
    /// at once when the new one cannot take its place.
    fn swap_in(&self, incoming: &Path, id: &str) -> Result<Outcome> {
        let dest = self.folder.join(id);
        let trash = self.aside(TRASH_PREFIX, &format!("{id}{ASIDE_ID_END}"));
        let had = fs::symlink_metadata(&dest).is_ok();
        if had {
            fs::rename(&dest, &trash).context(FileAction::Move, &dest)?;
        }
        if let Err(e) = fs::rename(incoming, &dest).context(FileAction::Move, &dest) {
            if had {
                let _ = fs::rename(&trash, &dest);
            }
            return Err(e.into());
        }
        remove_dir(&trash);
        sync_dir(self.folder)?;
        Ok(if had { Outcome::Updated } else { Outcome::Added })
    }

    /// Mends what an interrupted change left: a theme set aside and not
    /// replaced goes back in its place; the rest is deleted. Nothing else
    /// changes the folder while the lock is held, so nothing is in progress.
    fn tidy(&self) {
        let Ok(entries) = fs::read_dir(self.folder) else { return };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let set_aside_id = name.strip_prefix(TRASH_PREFIX).and_then(|rest| rest.split_once(ASIDE_ID_END)).map(|(id, _)| id.to_string());
            match set_aside_id {
                Some(id) if is_theme_id(&id) && fs::symlink_metadata(self.folder.join(&id)).is_err() => {
                    let _ = fs::rename(entry.path(), self.folder.join(&id));
                }
                _ if name.starts_with(INCOMING_PREFIX) || name.starts_with(TRASH_PREFIX) => remove_dir(&entry.path()),
                _ => {}
            }
        }
    }
}

/// Writes `json` and `files` into the new folder `dest`.
fn write_package(dest: &Path, json: &str, files: &[(&str, MediaSource)]) -> Result<()> {
    fs::create_dir_all(dest).context(FileAction::CreateFolder, dest)?;
    for (file, source) in files {
        if !is_portable_path(file) || *file == THEME_JSON {
            return Err(ThemePackageError::LeadsOut((*file).to_string()));
        }
        source.write_to(dest, file)?;
    }
    let path = dest.join(THEME_JSON);
    fs::write(&path, json).context(FileAction::Write, &path)?;
    File::open(&path).and_then(|file| file.sync_all()).context(FileAction::Write, &path)?;
    Ok(())
}

/// The lock file of a themes folder, held exclusively for a change and
/// shared for a read, between this app's threads and its MCP server.
struct FolderLock {
    _held: Option<File>,
}

impl FolderLock {
    fn exclusive(folder: &Path) -> Result<FolderLock> {
        let path = folder.join(LOCK_FILE);
        let file = File::options().create(true).truncate(false).write(true).open(&path).context(FileAction::Write, &path)?;
        file.lock().context(FileAction::Write, &path)?;
        Ok(FolderLock { _held: Some(file) })
    }

    /// A shared hold; none when the folder has no lock file yet, as no theme
    /// was ever written there, or when it cannot be opened: reading goes on.
    fn shared(folder: &Path) -> FolderLock {
        let file = File::open(folder.join(LOCK_FILE)).ok().filter(|file| file.lock_shared().is_ok());
        FolderLock { _held: file }
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::unique_suffix;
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

    /// `theme.json` of a theme `id` of `version` with its own default background.
    pub(crate) fn manifest_json(id: &str, version: &str) -> String {
        serde_json::json!({
            "format": 1, "id": id, "version": version, "name": { "cs": "Les", "en": "Forest" },
            "colors": { "accent": "#ff8800" }, "backgrounds": { "default": "backgrounds/forest.png" }
        })
        .to_string()
    }

    const PICTURE: &[u8] = b"\x89PNG\r\n\x1a\nforest";

    pub(crate) fn saved(folder: &Path, id: &str, version: &str) -> PathBuf {
        let picture = MediaSource::Bytes { name: "forest.png", bytes: PICTURE };
        update(folder, |locked| locked.save(&manifest_json(id, version), &[("backgrounds/forest.png", picture)])).unwrap();
        folder.join(id)
    }

    /// A quiz folder `root` that carries the package in `package`.
    fn carrying(package: &Path) -> PathBuf {
        let root = temp("root");
        let theme = root.join(QUIZ_THEME_FOLDER);
        fs::create_dir_all(theme.join("backgrounds")).unwrap();
        for file in [THEME_JSON, "backgrounds/forest.png"] {
            fs::copy(package.join(file), theme.join(file)).unwrap();
        }
        root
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
    fn a_broken_or_misplaced_package_is_left_out_alone() {
        let folder = temp("broken");
        saved(&folder, "custom.forest-1", "1.0.0");
        let missing = saved(&folder, "custom.gone-1", "1.0.0");
        fs::remove_file(missing.join("backgrounds/forest.png")).unwrap();
        let elsewhere = saved(&folder, "custom.moved-1", "1.0.0");
        fs::rename(elsewhere, folder.join("custom.other-1")).unwrap();
        let all = installed_themes(&builtin(), &folder).unwrap();
        let ids: Vec<&str> = all.themes.iter().map(|theme| theme.id.as_str()).collect();
        assert_eq!(ids, [DEFAULT_THEME_ID, "custom.forest-1"]);
        assert_eq!(all.skipped.len(), 2, "{:?}", all.skipped);
        assert!(all.skipped[0].contains("no file backgrounds/forest.png"), "{:?}", all.skipped);
        assert!(all.skipped[1].contains("not the folder's name"), "{:?}", all.skipped);
        // A misplaced copy is never taken for the theme it names, nor for its folder.
        assert_eq!(installed(&folder, "custom.other-1"), None);
        assert_eq!(installed(&folder, "custom.moved-1"), None);
        let changed = update(&folder, |locked| locked.package("custom.other-1").map(|_| ()));
        assert!(matches!(changed, Err(ThemePackageError::Misplaced { .. })), "{changed:?}");
    }

    #[test]
    fn a_missing_themes_folder_has_only_the_apps_own() {
        assert_eq!(installed_themes(&builtin(), &temp("none").join("themes")).unwrap().themes.len(), 1);
    }

    #[test]
    fn a_quiz_brings_its_own_theme_only_and_only_when_it_is_newer() {
        let (from, to) = (temp("from"), temp("to"));
        let package = saved(&from, "custom.forest-1", "1.0.2");
        // Files the manifest does not name stay behind.
        fs::write(package.join("notes.txt"), "x").unwrap();
        let root = carrying(&package);
        assert_eq!(install_carried(&root, Some("custom.other-1"), &to).unwrap(), None, "not the quiz's theme");
        assert_eq!(install_carried(&root, None, &to).unwrap(), None);
        assert_eq!(install_carried(&root, Some("custom.forest-1"), &to).unwrap(), Some(("custom.forest-1".into(), Outcome::Added)));
        assert!(!to.join("custom.forest-1/notes.txt").exists());
        assert_eq!(install_carried(&root, Some("custom.forest-1"), &to).unwrap().unwrap().1, Outcome::Kept);
        let older = carrying(&saved(&from, "custom.forest-1", "1.0.1"));
        assert_eq!(install_carried(&older, Some("custom.forest-1"), &to).unwrap().unwrap().1, Outcome::Kept, "an older one never replaces it");
        assert_eq!(read_package(&to.join("custom.forest-1")).unwrap().source.manifest.version, [1, 0, 2]);
        let newer = carrying(&saved(&from, "custom.forest-1", "1.1.0"));
        assert_eq!(install_carried(&newer, Some("custom.forest-1"), &to).unwrap().unwrap().1, Outcome::Updated);
        assert_eq!(read_package(&to.join("custom.forest-1")).unwrap().source.manifest.version, [1, 1, 0]);
        assert_eq!(fs::read_dir(&to).unwrap().count(), 2, "the theme and the lock file, nothing left over");
    }

    #[test]
    fn a_carried_theme_keeps_what_a_newer_app_wrote() {
        let (from, to) = (temp("newer-from"), temp("newer-to"));
        let package = saved(&from, "custom.forest-1", "1.0.0");
        let mut json: serde_json::Value = serde_json::from_str(&manifest_json("custom.forest-1", "1.0.0")).unwrap();
        json["sounds"] = serde_json::json!({ "buzz": "x" });
        fs::write(package.join(THEME_JSON), json.to_string()).unwrap();
        install_carried(&carrying(&package), Some("custom.forest-1"), &to).unwrap();
        let installed: serde_json::Value = serde_json::from_str(&fs::read_to_string(to.join("custom.forest-1").join(THEME_JSON)).unwrap()).unwrap();
        assert_eq!(installed["sounds"], json["sounds"]);
    }

    #[test]
    fn the_apps_own_ids_are_never_written_or_deleted() {
        let folder = temp("reserved");
        let picture = MediaSource::Bytes { name: "forest.png", bytes: PICTURE };
        let taken = update(&folder, |locked| locked.save(&manifest_json("builtin.forest", "1.0.0"), &[("backgrounds/forest.png", picture)]));
        assert!(matches!(taken, Err(ThemePackageError::Theme(ThemeError::ReservedId(_)))), "{taken:?}");
        assert!(matches!(remove(&folder, DEFAULT_THEME_ID), Err(ThemePackageError::Theme(ThemeError::ReservedId(_)))));
        assert!(matches!(update(&folder, |locked| locked.package(DEFAULT_THEME_ID).map(|_| ())), Err(ThemePackageError::Theme(ThemeError::ReservedId(_)))));
        let root = carrying(&saved(&temp("reserved-from"), "custom.forest-1", "1.0.0"));
        fs::write(root.join(QUIZ_THEME_FOLDER).join(THEME_JSON), manifest_json(DEFAULT_THEME_ID, "99.0.0")).unwrap();
        assert!(install_carried(&root, Some(DEFAULT_THEME_ID), &folder).is_err());
        assert!(!folder.join(DEFAULT_THEME_ID).exists());
    }

    #[test]
    fn a_package_missing_a_file_is_not_written() {
        let folder = temp("incomplete");
        let failed = update(&folder, |locked| locked.save(&manifest_json("custom.forest-1", "1.0.0"), &[]));
        assert!(matches!(failed, Err(ThemePackageError::MissingFile(_))), "{failed:?}");
        let outside = MediaSource::Bytes { name: "x.png", bytes: PICTURE };
        let failed = update(&folder, |locked| locked.save(&manifest_json("custom.forest-1", "1.0.0"), &[("../x.png", outside)]));
        assert!(matches!(failed, Err(ThemePackageError::LeadsOut(_))), "{failed:?}");
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 1, "nothing is left behind but the lock file");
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
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 1, "only the lock file");
    }

    #[test]
    fn a_change_that_stopped_halfway_is_mended() {
        let folder = temp("mend");
        let package = saved(&folder, "custom.forest-1", "1.0.0");
        // Set aside for a change that stopped before its new package took the place.
        fs::rename(&package, folder.join(aside_name(TRASH_PREFIX, "custom.forest-1~"))).unwrap();
        fs::create_dir_all(folder.join(aside_name(INCOMING_PREFIX, ""))).unwrap();
        assert_eq!(installed_themes(&builtin(), &folder).unwrap().themes.len(), 1, "a reader sees it missing until the next change");
        saved(&folder, "custom.sea-1", "1.0.0");
        assert_eq!(installed_themes(&builtin(), &folder).unwrap().themes.len(), 3);
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 3, "two themes and the lock file");
    }

    #[test]
    fn changes_from_two_threads_take_turns() {
        let folder = temp("turns");
        saved(&folder, "custom.forest-1", "1.0.0");
        let bump = |folder: &Path| {
            update(folder, |locked| {
                let read = locked.package("custom.forest-1")?;
                let mut manifest = read.source.manifest.clone();
                manifest.version = manifest.next_version().unwrap();
                let picture = read.folder.join("backgrounds/forest.png");
                locked.save(&manifest.to_json(), &[("backgrounds/forest.png", MediaSource::File(&picture))])
            })
            .unwrap()
        };
        std::thread::scope(|scope| {
            for _ in 0..4 {
                scope.spawn(|| {
                    for _ in 0..10 {
                        bump(&folder);
                        assert!(installed(&folder, "custom.forest-1").is_some(), "a reader never sees it missing");
                    }
                });
            }
        });
        assert_eq!(read_package(&folder.join("custom.forest-1")).unwrap().source.manifest.version, [1, 0, 40], "no change was lost");
    }
}
