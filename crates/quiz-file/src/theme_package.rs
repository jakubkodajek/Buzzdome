//! Theme packages on disk (spec 5.2): a folder with `theme.json` and the
//! fonts and backgrounds it names (TH-3). The themes made on this computer
//! are installed as folders `<id>/` in the app's `THEMES_FOLDER` (TH-6); a
//! quiz file carries the theme it uses in its `QUIZ_THEME_FOLDER`, so the
//! quiz looks the same on another computer, where opening it installs the
//! theme (TH-1).
//!
//! The app and the MCP server (another process) both write the themes
//! folder. A new package is written into a folder of its own first
//! (`Staged`), with no lock held; then every change holds the folder's lock
//! file (`LOCK_FILE`) exclusively while it puts the package in place
//! (`update`), and every read holds it shared: a reader never sees a theme
//! halfway through being replaced, and two changes of one theme happen one
//! after the other. While the app runs a show it holds `SHOW_FILE`, and no
//! change is made (`ThemePackageError::ShowRunning`): the projector keeps
//! drawing the files it was given.

use crate::{aside_name, leads_inside, remove_dir, sync_dir, Context, FileAction, MediaSource, QuizFileError, INCOMING_PREFIX, TRASH_PREFIX};
use quiz_core::{
    extension, is_portable_path, is_theme_id, resolve_themes, Ignored, MediaKind, Theme, ThemeError, ThemeManifest, ThemeSource, BUILTIN_PREFIX,
    FONT_EXTENSIONS, MAX_THEME_JSON_BYTES,
};
use std::collections::BTreeSet;
use std::fs::{self, File, TryLockError};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime};

/// The manifest at the root of a theme package.
pub const THEME_JSON: &str = "theme.json";
/// The folder of the app's data that holds the installed themes (TH-6).
pub const THEMES_FOLDER: &str = "themes";
/// The folder of a quiz file that carries the quiz's theme.
pub const QUIZ_THEME_FOLDER: &str = "theme";
/// The lock file of the themes folder.
const LOCK_FILE: &str = ".lock";
/// The file the app holds while it runs a show (`hold_for_show`).
const SHOW_FILE: &str = ".show";
/// The mark of a package made on this computer by an AI assistant
/// (`save_theme`), which a quiz file never replaces: a version number tells
/// nothing of who made a theme. Not a file of the package: never carried.
const MADE_HERE: &str = ".made-here";
/// Largest font file of a theme, in bytes: a variable font with many
/// scripts stays far below it.
pub const MAX_FONT_BYTES: u64 = 10 << 20;
/// Largest background picture and video, in bytes (BG-2).
pub const MAX_BACKGROUND_PICTURE_BYTES: u64 = 20 << 20;
pub const MAX_BACKGROUND_VIDEO_BYTES: u64 = 200 << 20;
/// Largest theme package, its files together, in bytes: a video for each
/// of two screens and pictures for the rest.
pub const MAX_PACKAGE_BYTES: u64 = 512 << 20;
/// Most themes, and bytes of them together, the themes folder takes: it is
/// on the disk the show's journal is written to.
pub const MAX_THEMES: usize = 200;
pub const MAX_THEMES_BYTES: u64 = 4 << 30;
/// Between a theme's id and the rest of the name of its folder set aside
/// while it is replaced, so an interrupted replacement can be undone.
const ASIDE_ID_END: char = '~';
/// How old a folder being written must be before `tidy` takes it for one
/// an interrupted change left: younger ones may be a writer's at work.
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
    #[error("the theme's files are larger than {} MB together", MAX_PACKAGE_BYTES >> 20)]
    PackageTooLarge,
    #[error("the theme in the folder {folder} has the id {id}, not the folder's name")]
    Misplaced { folder: String, id: String },
    #[error("no theme {0} was made on this computer")]
    NotInstalled(String),
    #[error("a show is running in Buzzdome: themes change only once it is closed")]
    ShowRunning,
    #[error("there are {MAX_THEMES} themes, or {} GB of them, on this computer already: delete one in Studio first", MAX_THEMES_BYTES >> 30)]
    TooManyThemes,
    #[error("the theme {0} was set aside by a change that stopped halfway and is put back once its files are free: try again in a moment")]
    PuttingBack(String),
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
    /// The package's files, `theme.json` aside: those its manifest names,
    /// and those a key this app does not know names, so a newer app's
    /// theme keeps them when it is copied (TH-5).
    pub files: Vec<String>,
    /// It was made on this computer (`MADE_HERE`).
    pub made_here: bool,
}

/// The text of the `theme.json` in `package`, read no further than a
/// manifest may be long, so one longer is refused when parsed.
fn theme_json_text(package: &Path) -> io::Result<String> {
    let mut json = String::new();
    File::open(package.join(THEME_JSON))?.take(MAX_THEME_JSON_BYTES as u64 + 1).read_to_string(&mut json)?;
    Ok(json)
}

/// Reads the theme package in `folder` and checks its files.
pub fn read_package(folder: &Path) -> Result<Package> {
    let path = folder.join(THEME_JSON);
    // Read only from the package itself, as its files are (`check_file`): never through a link out of it.
    if !leads_inside(&path, folder).unwrap_or(true) {
        return Err(ThemePackageError::LeadsOut(THEME_JSON.into()));
    }
    let json = theme_json_text(folder).context(FileAction::Read, &path)?;
    let (manifest, ignored) = ThemeManifest::from_json(&json)?;
    let mut files: Vec<String> = manifest.files().into_iter().map(str::to_owned).collect();
    let mut total = 0;
    for file in &files {
        total += check_file(folder, file)?;
    }
    // A file a newer app's key names goes with the package when it is there.
    for file in named_files(&json) {
        if !files.contains(&file) {
            if let Ok(size) = check_file(folder, &file) {
                total += size;
                files.push(file);
            }
        }
    }
    if total > MAX_PACKAGE_BYTES {
        return Err(ThemePackageError::PackageTooLarge);
    }
    let made_here = folder.join(MADE_HERE).is_file();
    let source = ThemeSource { manifest, root: folder_prefix(folder) };
    Ok(Package { source, ignored, json, folder: folder.to_path_buf(), files, made_here })
}

/// Every text in `theme.json` that reads as the path of a file of the
/// package: portable, with an extension, and not `theme.json` itself.
fn named_files(json: &str) -> Vec<String> {
    fn walk(value: &serde_json::Value, found: &mut Vec<String>) {
        match value {
            serde_json::Value::String(text) => {
                if is_package_file(text) && !extension(text).is_empty() && !found.contains(text) {
                    found.push(text.clone());
                }
            }
            serde_json::Value::Array(values) => values.iter().for_each(|value| walk(value, found)),
            serde_json::Value::Object(values) => values.values().for_each(|value| walk(value, found)),
            _ => {}
        }
    }
    let mut found = Vec::new();
    if let Ok(value) = serde_json::from_str(json) {
        walk(&value, &mut found);
    }
    found
}

/// The folder `folder` as a theme's `root`: its path ending with a separator.
pub fn folder_prefix(folder: &Path) -> String {
    folder.join("").to_string_lossy().into_owned()
}

/// Checks the file `file` of the package in `folder`: there, inside it, and
/// not larger than files of its kind may be. Returns its size.
fn check_file(folder: &Path, file: &str) -> Result<u64> {
    if !is_package_file(file) {
        return Err(ThemePackageError::LeadsOut(file.into()));
    }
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

/// Whether `file` can be a file of a theme package: a portable path
/// (`is_portable_path`) of at most `MAX_PATH_PARTS` names, each short enough
/// to take the token a new name gets (`Staged::place`) on every system.
pub(crate) fn is_package_path(file: &str) -> bool {
    is_portable_path(file) && file.split('/').count() <= MAX_PATH_PARTS && file.split('/').all(|part| part.len() <= MAX_NAME_BYTES)
}

/// Whether `file` may be one of the files a package's `theme.json` names: a
/// package path (`is_package_path`) that is not the manifest itself, in any
/// letter case (one file where case is ignored, as on Windows and macOS:
/// `quiz_core::file_key`),
/// and has no hidden part, such as the app's own `.made-here`. So what
/// reads as a package is what installs.
fn is_package_file(file: &str) -> bool {
    is_package_path(file) && quiz_core::file_key(file) != quiz_core::file_key(THEME_JSON) && !file.split('/').any(|part| part.starts_with('.'))
}

/// Longest name of a folder or file in a theme package, in bytes: with a
/// new name's token (17 bytes) it stays under the 255 systems allow.
const MAX_NAME_BYTES: usize = 128;

/// Most names in the path of a theme's file, such as `backgrounds/round/1.png`.
const MAX_PATH_PARTS: usize = 4;

/// The new `theme.json` of a package being saved, until it takes that name.
const NEW_THEME_JSON: &str = ".theme.json.new";

/// Whether the theme id `id` names a folder on every supported system: a
/// theme id (`is_theme_id`) that is no Windows device name, such as `con.x`.
fn is_folder_id(id: &str) -> bool {
    is_theme_id(id) && is_portable_path(id)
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
/// cannot be read. Names starting with `.` are the lock files, and folders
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
    installed_package(folder, id).map(|read| read.folder)
}

fn installed_package(folder: &Path, id: &str) -> Option<Package> {
    if !is_folder_id(id) || id.starts_with(BUILTIN_PREFIX) {
        return None;
    }
    read_installed_package(folder, id).ok()
}

/// The theme package a quiz unpacked into `root` carries, if any: never
/// one its `theme` folder leads out of `root` to, through a link.
pub fn carried(root: &Path) -> Option<PathBuf> {
    let package = root.join(QUIZ_THEME_FOLDER);
    let inside = |path: &Path| leads_inside(path, root).unwrap_or(false);
    (package.join(THEME_JSON).is_file() && inside(&package) && inside(&package.join(THEME_JSON))).then_some(package)
}

/// The quiz's own theme `quiz_theme` the quiz unpacked into `root` carries,
/// read: none when it carries none, or another theme, or one of the app's.
fn carried_package(root: &Path, quiz_theme: Option<&str>) -> Result<Option<Package>> {
    let Some(package) = carried(root) else { return Ok(None) };
    // Another theme's package, or one of the app's, is no fault of the quiz's, broken or not.
    if quiz_theme.is_none_or(|id| id.starts_with(BUILTIN_PREFIX)) || carried_id(&package).as_deref() != quiz_theme {
        return Ok(None);
    }
    let read = read_package(&package)?;
    let id = &read.source.manifest.id;
    if quiz_theme != Some(id.as_str()) || id.starts_with(BUILTIN_PREFIX) {
        return Ok(None);
    }
    Ok(Some(read))
}

/// A theme package as a quiz file carries it: its `theme.json` and the
/// files beside it, in `folder`.
#[derive(Debug, Clone)]
pub struct Carried {
    pub folder: PathBuf,
    pub json: String,
    pub files: Vec<String>,
}

impl From<Package> for Carried {
    fn from(package: Package) -> Carried {
        Carried { folder: package.folder, json: package.json, files: package.files }
    }
}

/// Most files of a package that a quiz carries as it came (`read_as_is`).
const MAX_CARRIED_FILES: usize = 1000;

/// The package a quiz unpacked into `root` that this app cannot read, such
/// as a newer app's or a broken one, as it came: its `theme.json` as JSON
/// and every file beside it that a package may hold (`is_package_file`),
/// none a link, within the limits of a package. So a quiz saved again
/// keeps the theme it came with though this computer cannot show it. None
/// when it is no such package.
pub fn read_as_is(package: &Path) -> Option<Carried> {
    let root = package.parent()?;
    if carried(root).as_deref() != Some(package) {
        return None;
    }
    let json = theme_json_text(package).ok()?;
    if json.len() > MAX_THEME_JSON_BYTES || !serde_json::from_str::<serde_json::Value>(&json).ok()?.is_object() {
        return None;
    }
    let (mut files, mut total) = (Vec::new(), 0);
    // Folder by folder, never into a link, no deeper than a package's paths go.
    let mut folders = vec![(package.to_path_buf(), String::new())];
    while let Some((folder, prefix)) = folders.pop() {
        for entry in fs::read_dir(&folder).ok()?.flatten() {
            // A name no package may have, such as a hidden one or one not in Unicode, is none of the package's.
            let Some(name) = entry.file_name().to_str().filter(|name| !name.starts_with('.')).map(str::to_owned) else { continue };
            let file = format!("{prefix}{name}");
            match entry.file_type().ok()? {
                kind if kind.is_dir() && file.split('/').count() < MAX_PATH_PARTS => folders.push((entry.path(), format!("{file}/"))),
                kind if kind.is_file() && is_package_file(&file) => {
                    total += entry.metadata().ok()?.len();
                    files.push(file);
                }
                _ => {}
            }
            if files.len() > MAX_CARRIED_FILES || total > MAX_PACKAGE_BYTES {
                return None;
            }
        }
    }
    files.sort();
    Some(Carried { folder: package.to_path_buf(), json, files })
}

/// The id a `theme.json` in `package` gives as JSON, though it may not read as a manifest here.
fn raw_id(package: &Path) -> Option<String> {
    let json = theme_json_text(package).ok()?;
    serde_json::from_str::<serde_json::Value>(&json).ok()?.get("id")?.as_str().map(str::to_owned)
}

/// The id the `theme.json` in `package` gives, if it reads as a manifest.
fn carried_id(package: &Path) -> Option<String> {
    let json = theme_json_text(package).ok()?;
    ThemeManifest::from_json(&json).ok().map(|(manifest, _)| manifest.id)
}

/// The theme package a quiz file of a quiz in the theme `id` carries: the
/// one installed in `folder`, or the one the quiz brought, unpacked in
/// `root`, when it is that theme, reads and is newer (its install failed)
/// than an installed one not made here, or, when none is installed, the one
/// it brought that does not read here (`read_as_is`).
/// So saving a quiz again never drops the theme it came with, even where it
/// is not installed or cannot be.
pub fn package_for(id: Option<&str>, folder: Option<&Path>, root: &Path) -> Option<PathBuf> {
    let _shared = folder.map(FolderLock::shared);
    let installed = folder.and_then(|folder| installed_package(folder, id?));
    let brought = carried_package(root, id).ok().flatten();
    match (installed, brought) {
        // A design made here is the one this computer shows: a quiz never brings another in its place (`install_carried`).
        (Some(installed), _) if installed.made_here => Some(installed.folder),
        (Some(installed), Some(brought)) if brought.source.manifest.version > installed.source.manifest.version => Some(brought.folder),
        (Some(installed), _) => Some(installed.folder),
        (None, Some(brought)) => Some(brought.folder),
        // One this app cannot read goes as it came (`read_as_is`), never one of the app's.
        (None, None) => carried(root)
            .filter(|package| id.is_some_and(|id| !id.starts_with(BUILTIN_PREFIX)) && raw_id(package).as_deref() == id && read_as_is(package).is_some()),
    }
}

/// What became of a theme.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    /// It was not installed before.
    Added,
    /// It replaced the one installed.
    Updated,
    /// The one installed stays: it is as new or newer, or made here.
    Kept,
}

/// Installs the theme a quiz unpacked into `root` carries into `folder`,
/// when it is the quiz's theme `quiz_theme` (a quiz brings no other) and
/// newer than the one installed (TH-1), unless that one was made on this
/// computer: a quiz file never replaces the quizmaster's own design. Its
/// `theme.json` is copied as it is, so a newer app's keys stay (TH-5), with
/// its files. None when the quiz carries no theme of its own.
pub fn install_carried(root: &Path, quiz_theme: Option<&str>, folder: &Path) -> Result<Option<(String, Outcome)>> {
    let Some(read) = carried_package(root, quiz_theme)? else { return Ok(None) };
    let outcome = install(&read, folder, false)?;
    Ok(Some((read.source.manifest.id, outcome)))
}

/// Installs the package `read` into `folder`, marked made here when
/// `made_here`, unless the installed one stays (`replaces`). In the
/// place of one installed, its files get new names (`fresh_names`), so a
/// window that showed the old one shows the new files, never ones it had
/// cached by name, unless the names would take its `theme.json` past its
/// limit; else its `theme.json` is copied as it is.
fn install(read: &Package, folder: &Path, made_here: bool) -> Result<Outcome> {
    let id = read.source.manifest.id.as_str();
    // Most quizzes bring a theme that is there already: nothing is copied then.
    let (replaces_installed, waits) = {
        let _shared = FolderLock::shared(folder);
        (replaces(folder, read, made_here), waiting_aside(folder))
    };
    if replaces_installed.is_none() {
        return Ok(Outcome::Kept);
    }
    // Nothing is copied for a place a copy set aside waits to take again (`Locked::save`).
    if waits.is_some() {
        // A change puts it back first (`Locked::tidy`), now its files may be free.
        if let Some(waiting) = update(folder, |locked| Ok(locked.waiting_aside()))? {
            return Err(ThemePackageError::PuttingBack(waiting));
        }
    }
    if show_running(folder) {
        return Err(ThemePackageError::ShowRunning);
    }
    // Nothing is copied that the folder would not take, `theme.json` as long as it may grow too.
    let bytes = read.files.iter().filter_map(|file| fs::metadata(read.folder.join(file)).ok()).map(|meta| meta.len()).sum::<u64>() + MAX_THEME_JSON_BYTES as u64;
    check_room(folder, id, bytes)?;
    let staged = Staged::new(folder)?;
    let json = if folder.join(id).exists() {
        fresh_names(read, &staged)?
    } else {
        for file in &read.files {
            staged.write(file, MediaSource::File(&read.folder.join(file)))?;
        }
        read.json.clone()
    };
    update(folder, |locked| {
        match replaces(folder, read, made_here) {
            None => Ok(Outcome::Kept),
            Some(mark) => locked.save(staged, &json, None, mark),
        }
    })
}

/// What becomes of the theme installed in `folder` with the id of `read`
/// (marked made here when `made_here`): none when it stays, else whether
/// `read` is marked made here in its place. One made here stays for any
/// that was not, and any stays for one no newer. One made here that no
/// longer reads gives way to a whole copy, which keeps its mark, so the
/// next quiz file does not replace it either.
fn replaces(folder: &Path, read: &Package, made_here: bool) -> Option<bool> {
    let id = &read.source.manifest.id;
    let mine = folder.join(id).join(MADE_HERE).is_file();
    match installed_package(folder, id) {
        Some(installed) if (mine && !made_here) || installed.source.manifest.version >= read.source.manifest.version => None,
        _ => Some(made_here || mine),
    }
}

/// Copies the files of `read` into `staged` under new names (`Staged::place`)
/// and returns its `theme.json` naming them so. A name is replaced wherever
/// the manifest gives it, as files are found (`named_files`), so a newer
/// app's keys keep their files too (TH-5).
fn fresh_names(read: &Package, staged: &Staged) -> Result<String> {
    fn rename(value: &mut serde_json::Value, names: &[(String, String)]) {
        match value {
            serde_json::Value::String(text) => {
                if let Some((_, new)) = names.iter().find(|(old, _)| old == text) {
                    *text = new.clone();
                }
            }
            serde_json::Value::Array(values) => values.iter_mut().for_each(|value| rename(value, names)),
            serde_json::Value::Object(values) => values.values_mut().for_each(|value| rename(value, names)),
            _ => {}
        }
    }
    let mut json: serde_json::Value = serde_json::from_str(&read.json).map_err(|e| ThemeError::Json(e.to_string()))?;
    // What says which theme it is never names a file, whatever files the package has.
    let identity = |key: &str| matches!(key, "format" | "id" | "version" | "parent" | "name" | "author");
    let mut named = Vec::new();
    if let serde_json::Value::Object(fields) = &json {
        for (_, value) in fields.iter().filter(|(key, _)| !identity(key)) {
            named.extend(named_files(&value.to_string()));
        }
    }
    let mut names = Vec::new();
    for file in read.files.iter().filter(|file| named.contains(file)) {
        let (stem, ext) = file.rsplit_once('.').unwrap_or((file, ""));
        // An extension too long to leave room for a token keeps its file's name.
        if ext.len() + 18 > MAX_NAME_BYTES {
            staged.write(file, MediaSource::File(&read.folder.join(file)))?;
            continue;
        }
        // The name an earlier `place` gave, without its token, so names do not grow.
        let stem = stem.rsplit_once('-').filter(|(_, token)| token.len() == 16 && token.bytes().all(|b| b.is_ascii_hexdigit())).map_or(stem, |(stem, _)| stem);
        names.push((file.clone(), staged.place(stem, ext, MediaSource::File(&read.folder.join(file)))?));
    }
    if let serde_json::Value::Object(fields) = &mut json {
        for (_, value) in fields.iter_mut().filter(|(key, _)| !identity(key)) {
            rename(value, &names);
        }
    }
    let json = serde_json::to_string(&json).expect("a theme manifest serializes");
    let same_theme = ThemeManifest::from_json(&json).is_ok_and(|(manifest, _)| {
        let read = &read.source.manifest;
        (&manifest.id, manifest.version, &manifest.parent) == (&read.id, read.version, &read.parent)
    });
    if json.len() <= MAX_THEME_JSON_BYTES && same_theme {
        return Ok(json);
    }
    // Longer names would make a manifest near its limit too large: it keeps its own then, and all its files.
    for (old, new) in &names {
        let (old, new) = (staged.dir.join(old), staged.dir.join(new));
        if let Some(parent) = old.parent() {
            fs::create_dir_all(parent).context(FileAction::CreateFolder, parent)?;
        }
        fs::rename(&new, &old).context(FileAction::Move, &new)?;
    }
    for file in read.files.iter().filter(|file| !named.contains(file)) {
        staged.write(file, MediaSource::File(&read.folder.join(file)))?;
    }
    Ok(read.json.clone())
}

/// Deletes the theme `id` installed in `folder`, even one that no longer
/// reads. The app's own themes cannot be deleted.
pub fn remove(folder: &Path, id: &str) -> Result<()> {
    if id.starts_with(BUILTIN_PREFIX) {
        return Err(ThemeError::ReservedId(id.to_string()).into());
    }
    if !is_folder_id(id) {
        return Err(ThemePackageError::NotInstalled(id.to_string()));
    }
    update(folder, |locked| {
        let package = folder.join(id);
        if fs::symlink_metadata(&package).is_err() {
            return Err(ThemePackageError::NotInstalled(id.to_string()));
        }
        // An old copy of it set aside earlier must not come back (`Locked::tidy`). One that cannot lose
        // its id's name now (on Windows, a file in it is open) would: the deletion waits, the theme as it was.
        for (name, path) in locked.entries() {
            if set_aside_id(&name).as_deref() == Some(id) {
                let untagged = locked.aside(TRASH_PREFIX, "");
                fs::rename(&path, &untagged).context(FileAction::Move, &path)?;
                remove_dir(&untagged);
            }
        }
        // Moved aside first, so a file still open on Windows leaves no half theme in the gallery.
        let trash = locked.aside(TRASH_PREFIX, "");
        fs::rename(&package, &trash).context(FileAction::Move, &package)?;
        remove_dir(&trash);
        Ok(sync_dir(folder)?)
    })
}

/// The id of the theme the folder named `name` was set aside from while it
/// was replaced, if it is one.
fn set_aside_id(name: &str) -> Option<String> {
    let (id, _) = name.strip_prefix(TRASH_PREFIX)?.split_once(ASIDE_ID_END)?;
    is_folder_id(id).then(|| id.to_string())
}

/// Whether the app runs a show (`hold_for_show`), so the themes in
/// `folder` do not change.
pub fn show_running(folder: &Path) -> bool {
    let Ok(file) = File::open(folder.join(SHOW_FILE)) else { return false };
    matches!(file.try_lock_shared(), Err(TryLockError::WouldBlock))
}

/// The app's hold on the themes folder while it runs a show: no theme
/// changes (`update`) until it goes. The system lets it go when the app
/// ends, however it ends.
pub struct ShowHold {
    _file: File,
    /// A change already putting a theme in place was still at it when the
    /// show began (`hold_for_show`).
    pub change_running: bool,
}

/// Holds the themes folder `folder` for a show, once a change already
/// putting a theme in place is done: no other begins after it. It waits
/// for that change a little at most (`SETTLE_TRIES`), as the show state
/// is held meanwhile, and the show begins then all the same.
pub fn hold_for_show(folder: &Path) -> Result<ShowHold> {
    fs::create_dir_all(folder).context(FileAction::CreateFolder, folder)?;
    let path = folder.join(SHOW_FILE);
    let file = File::options().create(true).truncate(false).write(true).open(&path).context(FileAction::Write, &path)?;
    // Another process may be looking whether a show runs (`show_running`), which takes a moment.
    let mut tries = 0;
    loop {
        match file.try_lock() {
            Ok(()) => break,
            Err(TryLockError::WouldBlock) if tries < HOLD_TRIES => {
                tries += 1;
                std::thread::sleep(Duration::from_millis(10));
            }
            Err(TryLockError::WouldBlock) => return Err(ThemePackageError::ShowRunning),
            Err(TryLockError::Error(e)) => return Err(QuizFileError::Io { action: FileAction::Write, path, source: e }.into()),
        }
    }
    // A change that holds the folder now looked before the show began: it is let end first.
    let lock = File::open(folder.join(LOCK_FILE)).ok();
    let mut change_running = false;
    if let Some(lock) = &lock {
        for tries in 0.. {
            match lock.try_lock_shared() {
                Ok(()) => break,
                Err(TryLockError::WouldBlock) if tries < SETTLE_TRIES => std::thread::sleep(Duration::from_millis(10)),
                Err(_) => {
                    change_running = true;
                    break;
                }
            }
        }
    }
    Ok(ShowHold { _file: file, change_running })
}

/// How often `hold_for_show` looks whether a change is done, 10 ms apart.
const SETTLE_TRIES: u32 = 200;

/// How often `hold_for_show` tries again, 10 ms apart.
const HOLD_TRIES: u32 = 100;

/// Mends what an interrupted change left in the themes folder `folder`
/// (`Locked::tidy`), as the app starts: a theme set aside by a change that
/// stopped halfway is back before the gallery is read. It never waits: when
/// another process holds the folder now, or a show runs, the next change
/// mends it instead.
pub fn mend(folder: &Path) -> Result<()> {
    fs::create_dir_all(folder).context(FileAction::CreateFolder, folder)?;
    if show_running(folder) {
        return Ok(());
    }
    if let Some(lock) = FolderLock::try_exclusive(folder)? {
        Locked { folder, _lock: lock }.tidy();
    }
    Ok(())
}

/// Takes into `folder` the themes an AI app's server saved in `shadow`, a
/// copy of the themes folder Windows keeps for a packaged app (MSIX), whose
/// new files go there instead of where the server meant them ("Understanding
/// how packaged desktop apps run on Windows", learn.microsoft.com): each is
/// installed as it was made, unless the one installed is as new, or made
/// here and this one not, and then deleted from the copy. Says what became
/// of each, by id; a theme that cannot be taken stays for the next time.
/// One at fault itself is not tried again while it is as it was
/// (`refused`); one refused for room (found before anything is copied), a
/// show or the disk is tried next time. The copy is
/// held meanwhile (its `.lock`), and skipped when its server is changing it;
/// a theme the server saved again since it was read stays in it.
pub fn adopt(shadow: &Path, folder: &Path, refused: &mut BTreeSet<(PathBuf, String)>) -> Vec<(String, Result<Outcome>)> {
    let mut adopted = Vec::new();
    let Ok(Some(_held)) = FolderLock::try_exclusive(shadow) else { return adopted };
    for name in package_folders(shadow) {
        let Ok(read) = read_installed_package(shadow, &name) else { continue };
        let key = (read.folder.clone(), read.json.clone());
        if refused.contains(&key) {
            continue;
        }
        let outcome = install(&read, folder, read.made_here);
        match &outcome {
            Ok(_) if read_package(&read.folder).is_ok_and(|now| now.json == read.json) => remove_dir(&read.folder),
            // What the design itself is decides only these: room and the disk may change.
            Err(ThemePackageError::Theme(_) | ThemePackageError::MissingFile(_) | ThemePackageError::LeadsOut(_))
            | Err(ThemePackageError::TooLarge { .. } | ThemePackageError::PackageTooLarge | ThemePackageError::Misplaced { .. }) => {
                refused.insert(key);
            }
            Ok(_) | Err(_) => {}
        }
        adopted.push((name, outcome));
    }
    adopted
}

/// Changes the themes folder `folder` (made if missing) while holding its
/// lock, after mending what an interrupted change left (`Locked::tidy`).
/// Refused while the app runs a show.
pub fn update<T>(folder: &Path, change: impl FnOnce(&Locked) -> Result<T>) -> Result<T> {
    fs::create_dir_all(folder).context(FileAction::CreateFolder, folder)?;
    if show_running(folder) {
        return Err(ThemePackageError::ShowRunning);
    }
    let lock = FolderLock::exclusive(folder)?;
    // A show may have begun while this change waited for the folder.
    if show_running(folder) {
        return Err(ThemePackageError::ShowRunning);
    }
    let locked = Locked { folder, _lock: lock };
    locked.tidy();
    change(&locked)
}

/// A new package being written in the themes folder, with no lock held,
/// before a change puts it in place (`Locked::save`). Deleted if it is not.
pub struct Staged {
    dir: PathBuf,
}

impl Staged {
    /// A new, empty package folder in the themes folder `folder`.
    pub fn new(folder: &Path) -> Result<Staged> {
        let dir = folder.join(aside_name(INCOMING_PREFIX, ""));
        fs::create_dir_all(&dir).context(FileAction::CreateFolder, &dir)?;
        Ok(Staged { dir })
    }

    /// Writes `source` as the package's file `file`, refused once it grows
    /// past what a file of its kind may be (`size_limit`).
    pub fn write(&self, file: &str, source: MediaSource) -> Result<()> {
        if !is_package_file(file) {
            return Err(ThemePackageError::LeadsOut(file.to_string()));
        }
        // A show that began meanwhile has the disk to itself: the copy stops.
        if self.dir.parent().is_some_and(show_running) {
            return Err(ThemePackageError::ShowRunning);
        }
        let limit = size_limit(file);
        source.write_within(&self.dir, file, limit).map_err(|e| match e {
            QuizFileError::TooLarge => ThemePackageError::TooLarge { file: file.to_string(), limit },
            e => e.into(),
        })?;
        Ok(())
    }

    /// Writes `source` as a new file of the package, named `stem`, a name
    /// no file of an earlier version has, and `extension`; returns its path
    /// in the package. A window showing the file before shows the new one
    /// once it reads the theme again, never a copy it had cached.
    pub fn place(&self, stem: &str, extension: &str, source: MediaSource) -> Result<String> {
        static PLACED: AtomicU64 = AtomicU64::new(0);
        let token = (crate::unique_suffix() as u64).wrapping_add(PLACED.fetch_add(1, Ordering::Relaxed));
        // The name is shortened, if need be, so that it takes its token within `MAX_NAME_BYTES`.
        let (folders, name) = stem.rsplit_once('/').map_or(("", stem), |(folders, name)| (folders, name));
        let mut keep = MAX_NAME_BYTES.saturating_sub(18 + extension.len()).min(name.len());
        while !name.is_char_boundary(keep) {
            keep -= 1;
        }
        let name = &name[..keep];
        let file = if folders.is_empty() { format!("{name}-{token:016x}.{extension}") } else { format!("{folders}/{name}-{token:016x}.{extension}") };
        self.write(&file, source)?;
        Ok(file)
    }
}

impl Drop for Staged {
    fn drop(&mut self) {
        remove_dir(&self.dir);
    }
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

    /// Whether a theme, or anything, has the folder `id`.
    pub fn taken(&self, id: &str) -> bool {
        fs::symlink_metadata(self.folder.join(id)).is_ok()
    }

    /// The installed package of the theme `id` made on this computer.
    pub fn package(&self, id: &str) -> Result<Package> {
        if id.starts_with(BUILTIN_PREFIX) {
            return Err(ThemeError::ReservedId(id.to_string()).into());
        }
        if let Some(waiting) = self.waiting_aside().filter(|waiting| waiting == id) {
            return Err(ThemePackageError::PuttingBack(waiting));
        }
        if !is_folder_id(id) || !self.taken(id) {
            return Err(ThemePackageError::NotInstalled(id.to_string()));
        }
        read_installed_package(self.folder, id)
    }

    /// Puts the package `staged` in place: `json` as its `theme.json`, the
    /// files written into it, and each file of `from`, the package it
    /// replaces, that `json` still names (linked where the system can, as
    /// both are in this folder). It replaces the theme of its id once it is
    /// complete and checked (`read_package`); `made_here` marks it as made
    /// on this computer. The app's own ids are refused, and a theme past
    /// what the folder takes (`MAX_THEMES`, `MAX_THEMES_BYTES`).
    pub fn save(&self, staged: Staged, json: &str, from: Option<&Package>, made_here: bool) -> Result<Outcome> {
        let (manifest, _) = ThemeManifest::from_json(json)?;
        if manifest.id.starts_with(BUILTIN_PREFIX) {
            return Err(ThemeError::ReservedId(manifest.id).into());
        }
        if !is_folder_id(&manifest.id) {
            return Err(ThemeError::BadValue { field: "id".into(), value: manifest.id }.into());
        }
        // A whole copy set aside that could not go back yet is a theme installed: nothing changes meanwhile.
        if let Some(waiting) = self.waiting_aside() {
            return Err(ThemePackageError::PuttingBack(waiting));
        }
        let named = manifest.files().into_iter().map(str::to_owned).chain(named_files(json));
        for file in named.filter(|file| from.is_some_and(|from| from.files.contains(file))) {
            let dest = staged.dir.join(&file);
            if fs::symlink_metadata(&dest).is_ok() {
                continue;
            }
            let source = from.map(|from| from.folder.join(&file)).unwrap_or_default();
            if let Some(parent) = dest.parent() {
                fs::create_dir_all(parent).context(FileAction::CreateFolder, parent)?;
            }
            if fs::hard_link(&source, &dest).is_err() {
                staged.write(&file, MediaSource::File(&source))?;
            }
        }
        // Written beside and renamed over: never into a file linked from the installed package.
        let written = staged.dir.join(NEW_THEME_JSON);
        // One handle that may write: Windows flushes a file only through such a one.
        File::create(&written).and_then(|mut file| file.write_all(json.as_bytes()).and_then(|()| file.sync_all())).context(FileAction::Write, &written)?;
        let path = staged.dir.join(THEME_JSON);
        fs::rename(&written, &path).context(FileAction::Write, &path)?;
        if made_here {
            let mark = staged.dir.join(MADE_HERE);
            fs::write(&mark, "").context(FileAction::Write, &mark)?;
        }
        read_package(&staged.dir)?;
        self.check_room(&manifest.id, &staged.dir)?;
        self.swap_in(&staged.dir, &manifest.id)
    }

    /// Refuses the package in `incoming` for the theme `id` when the folder
    /// would hold too many themes, or too many bytes of them, with it.
    fn check_room(&self, id: &str, incoming: &Path) -> Result<()> {
        check_room(self.folder, id, folder_bytes(incoming))
    }

    /// A free path in the folder for a folder being written or set aside.
    fn aside(&self, prefix: &str, tag: &str) -> PathBuf {
        self.folder.join(aside_name(prefix, tag))
    }

    /// The folder's entries, by name.
    fn entries(&self) -> Vec<(String, PathBuf)> {
        let Ok(entries) = fs::read_dir(self.folder) else { return Vec::new() };
        entries.flatten().map(|entry| (entry.file_name().to_string_lossy().into_owned(), entry.path())).collect()
    }

    /// Puts the complete package `incoming` in the place of the theme `id`,
    /// which may be there: the old one is moved aside first, named after its
    /// id so that `tidy` puts it back if the change stops halfway, and back
    /// at once when the new one cannot take its place. Once the new one is
    /// in place, the old one loses its id's name before it is deleted, so
    /// what cannot be deleted yet never comes back.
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
        if had {
            let untagged = self.aside(TRASH_PREFIX, "");
            match fs::rename(&trash, &untagged) {
                Ok(()) => remove_dir(&untagged),
                Err(_) => remove_dir(&trash),
            }
        }
        sync_dir(self.folder)?;
        Ok(if had { Outcome::Updated } else { Outcome::Added })
    }

    /// Mends what an interrupted change left: a theme set aside and not
    /// replaced goes back in its place, another set aside is deleted, and
    /// so is a package being written that is old enough not to be a
    /// writer's at work (`LEFTOVER_AGE`).
    fn tidy(&self) {
        // Only a whole copy comes back, one half deleted is no theme; of two, the newer.
        let mut back: Vec<(String, [u32; 3], PathBuf)> = Vec::new();
        for (name, path) in self.entries() {
            let Some(id) = set_aside_id(&name).filter(|id| !self.taken(id)) else { continue };
            let Ok(read) = read_package(&path) else { continue };
            match back.iter_mut().find(|(other, ..)| *other == id) {
                Some(newest) if newest.1 >= read.source.manifest.version => {}
                Some(newest) => *newest = (id, read.source.manifest.version, path),
                None => back.push((id, read.source.manifest.version, path)),
            }
        }
        for (id, _, path) in back {
            let _ = fs::rename(&path, self.folder.join(&id));
        }
        for (name, path) in self.entries() {
            // One that could not go back now (on Windows, a file in it is open) is tried again next time.
            let waits = set_aside_id(&name).is_some_and(|id| !self.taken(&id)) && read_package(&path).is_ok();
            if leftover_goes(&name, waits, || is_old(&path)) {
                remove_dir(&path);
            }
        }
    }

    /// The theme a whole copy set aside waits to go back for (`waiting_aside`).
    fn waiting_aside(&self) -> Option<String> {
        waiting_aside(self.folder)
    }
}

/// The theme of which a whole copy set aside in `folder` waits to go back,
/// its place free (`Locked::tidy`), if one does. Until it is back, its name
/// is not in the gallery for another to be checked against, so no theme
/// changes meanwhile.
fn waiting_aside(folder: &Path) -> Option<String> {
    let entries = fs::read_dir(folder).ok()?;
    entries.flatten().find_map(|entry| {
        let id = set_aside_id(&entry.file_name().to_string_lossy())?;
        (fs::symlink_metadata(folder.join(&id)).is_err() && read_package(&entry.path()).is_ok()).then_some(id)
    })
}

/// Whether `tidy` deletes the folder `name` of a themes folder: a copy set
/// aside unless it `waits` to go back, and a package being written once it
/// is `old` (left by a change that stopped).
fn leftover_goes(name: &str, waits: bool, old: impl FnOnce() -> bool) -> bool {
    if name.starts_with(TRASH_PREFIX) {
        !waits
    } else {
        name.starts_with(INCOMING_PREFIX) && old()
    }
}

/// Whether `path` was last changed longer ago than `LEFTOVER_AGE`.
fn is_old(path: &Path) -> bool {
    fs::metadata(path).and_then(|meta| meta.modified()).is_ok_and(|at| SystemTime::now().duration_since(at).is_ok_and(|age| age > LEFTOVER_AGE))
}

/// Whether the themes folder `folder` has room for the theme `id` (empty
/// for a new one) of `bytes`, in the place of the one of that id if there
/// is one, before anything is copied; the change checks again (`Locked::save`).
pub fn has_room(folder: &Path, id: &str, bytes: u64) -> Result<()> {
    let _shared = FolderLock::shared(folder);
    // Nor while a copy set aside waits to go back, as the change would then be refused (`Locked::save`).
    if waiting_aside(folder).is_some() {
        drop(_shared);
        if let Some(waiting) = update(folder, |locked| Ok(locked.waiting_aside()))? {
            return Err(ThemePackageError::PuttingBack(waiting));
        }
        return has_room(folder, id, bytes);
    }
    check_room(folder, id, bytes)
}

/// Whether the themes folder `folder` has room for the theme `id` of
/// `bytes`, in the place of the one of that id if there is one.
fn check_room(folder: &Path, id: &str, bytes: u64) -> Result<()> {
    let others: Vec<String> = package_folders(folder).into_iter().filter(|name| name != id).collect();
    let bytes = others.iter().map(|name| folder_bytes(&folder.join(name))).sum::<u64>() + bytes;
    if others.len() >= MAX_THEMES || bytes > MAX_THEMES_BYTES {
        return Err(ThemePackageError::TooManyThemes);
    }
    Ok(())
}

/// The bytes of the files in `folder` and its folders.
fn folder_bytes(folder: &Path) -> u64 {
    // Folder by folder rather than by recursion, so however deep a folder goes it is counted.
    let mut folders = vec![folder.to_path_buf()];
    let mut bytes = 0;
    while let Some(folder) = folders.pop() {
        let Ok(entries) = fs::read_dir(&folder) else { continue };
        for entry in entries.flatten() {
            match entry.file_type() {
                Ok(kind) if kind.is_dir() => folders.push(entry.path()),
                Ok(kind) if kind.is_file() => bytes += entry.metadata().map_or(0, |meta| meta.len()),
                _ => {}
            }
        }
    }
    bytes
}

/// The lock file of a themes folder, held exclusively for a change and
/// shared for a read, between this app's threads and its MCP server.
pub(crate) struct FolderLock {
    _held: Option<File>,
}

impl FolderLock {
    fn exclusive(folder: &Path) -> Result<FolderLock> {
        let path = folder.join(LOCK_FILE);
        let file = File::options().create(true).truncate(false).write(true).open(&path).context(FileAction::Write, &path)?;
        file.lock().context(FileAction::Write, &path)?;
        Ok(FolderLock { _held: Some(file) })
    }

    /// An exclusive hold, unless another holds the folder now (none).
    fn try_exclusive(folder: &Path) -> Result<Option<FolderLock>> {
        let path = folder.join(LOCK_FILE);
        let file = File::options().create(true).truncate(false).write(true).open(&path).context(FileAction::Write, &path)?;
        match file.try_lock() {
            Ok(()) => Ok(Some(FolderLock { _held: Some(file) })),
            Err(TryLockError::WouldBlock) => Ok(None),
            Err(TryLockError::Error(e)) => Err(QuizFileError::Io { action: FileAction::Write, path, source: e }.into()),
        }
    }

    /// A shared hold; none when the folder has no lock file, as no theme
    /// was ever written there, or when it cannot be opened: reading goes on.
    pub(crate) fn shared(folder: &Path) -> FolderLock {
        let file = File::open(folder.join(LOCK_FILE)).ok().filter(|file| file.lock_shared().is_ok());
        FolderLock { _held: file }
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use quiz_core::DEFAULT_THEME_ID;

    pub(crate) fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("theme-package-{name}-{}-{}", std::process::id(), crate::unique_suffix()));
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

    /// Saves the theme `id` of `version` into `folder`, as a quiz brings it
    /// (`made_here` false) or as an AI assistant makes it.
    fn saved_as(folder: &Path, id: &str, version: &str, made_here: bool) -> PathBuf {
        let staged = Staged::new(folder).unwrap();
        staged.write("backgrounds/forest.png", MediaSource::Bytes { name: "forest.png", bytes: PICTURE }).unwrap();
        update(folder, |locked| locked.save(staged, &manifest_json(id, version), None, made_here)).unwrap();
        folder.join(id)
    }

    pub(crate) fn saved(folder: &Path, id: &str, version: &str) -> PathBuf {
        saved_as(folder, id, version, false)
    }

    /// A quiz folder `root` that carries the package in `package`.
    fn carrying(package: &Path) -> PathBuf {
        let root = temp("root");
        let theme = root.join(QUIZ_THEME_FOLDER);
        for file in read_package(package).unwrap().files.iter().map(String::as_str).chain([THEME_JSON]) {
            fs::create_dir_all(theme.join(file).parent().unwrap()).unwrap();
            fs::copy(package.join(file), theme.join(file)).unwrap();
        }
        root
    }

    /// Makes the folder `folder` look last changed `age` ago. Windows opens
    /// a folder only for backup, and changes its times only through a handle
    /// that may write its attributes.
    fn aged(folder: &Path, age: Duration) {
        #[cfg(windows)]
        let handle = {
            use std::os::windows::fs::OpenOptionsExt;
            const FILE_WRITE_ATTRIBUTES: u32 = 0x0100;
            const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x0200_0000;
            File::options().access_mode(FILE_WRITE_ATTRIBUTES).custom_flags(FILE_FLAG_BACKUP_SEMANTICS).open(folder).unwrap()
        };
        #[cfg(not(windows))]
        let handle = File::open(folder).unwrap();
        handle.set_modified(SystemTime::now() - age).unwrap();
    }

    /// The names in `folder`, sorted.
    fn listing(folder: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(folder).unwrap().map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        names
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
        // Yet both can be deleted, though the gallery does not list them.
        remove(&folder, "custom.gone-1").unwrap();
        remove(&folder, "custom.other-1").unwrap();
        assert_eq!(listing(&folder), [".lock", "custom.forest-1"]);
    }

    #[test]
    fn a_missing_themes_folder_has_only_the_apps_own() {
        assert_eq!(installed_themes(&builtin(), &temp("none").join("themes")).unwrap().themes.len(), 1);
    }

    #[test]
    fn a_quiz_brings_its_own_theme_only_and_only_when_it_is_newer() {
        let (from, to) = (temp("from"), temp("to"));
        let package = saved(&from, "custom.forest-1", "1.0.2");
        // Files no key names stay behind.
        fs::write(package.join("notes.txt"), "x").unwrap();
        let root = carrying(&package);
        fs::copy(package.join("notes.txt"), root.join(QUIZ_THEME_FOLDER).join("notes.txt")).unwrap();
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
        assert_eq!(listing(&to), [".lock", "custom.forest-1"], "nothing left over");
    }

    #[test]
    fn a_quiz_never_replaces_a_design_made_here() {
        let (mine, theirs) = (temp("mine"), temp("theirs"));
        saved_as(&mine, "custom.forest-1", "1.0.0", true);
        assert!(read_package(&mine.join("custom.forest-1")).unwrap().made_here);
        let hostile = carrying(&saved(&theirs, "custom.forest-1", "999.0.0"));
        assert!(!hostile.join(QUIZ_THEME_FOLDER).join(MADE_HERE).exists(), "the mark is never carried");
        assert_eq!(install_carried(&hostile, Some("custom.forest-1"), &mine).unwrap().unwrap().1, Outcome::Kept);
        assert_eq!(read_package(&mine.join("custom.forest-1")).unwrap().source.manifest.version, [1, 0, 0]);
    }

    #[test]
    fn a_newer_apps_theme_keeps_its_keys_and_their_files() {
        let (from, to) = (temp("newer-from"), temp("newer-to"));
        let package = saved(&from, "custom.forest-1", "1.0.0");
        let mut json: serde_json::Value = serde_json::from_str(&manifest_json("custom.forest-1", "1.0.0")).unwrap();
        json["sounds"] = serde_json::json!({ "buzz": "sounds/buzz.mp3" });
        json["backgrounds"]["lobby"] = "backgrounds/lobby.png".into();
        fs::write(package.join(THEME_JSON), json.to_string()).unwrap();
        fs::create_dir_all(package.join("sounds")).unwrap();
        fs::write(package.join("sounds/buzz.mp3"), "mp3").unwrap();
        fs::write(package.join("backgrounds/lobby.png"), PICTURE).unwrap();
        install_carried(&carrying(&package), Some("custom.forest-1"), &to).unwrap();
        let installed = to.join("custom.forest-1");
        let written: serde_json::Value = serde_json::from_str(&fs::read_to_string(installed.join(THEME_JSON)).unwrap()).unwrap();
        assert_eq!(written, json);
        assert!(installed.join("sounds/buzz.mp3").is_file());
        assert!(installed.join("backgrounds/lobby.png").is_file());
    }

    #[test]
    fn the_apps_own_ids_are_never_written_or_deleted() {
        let folder = temp("reserved");
        let staged = Staged::new(&folder).unwrap();
        staged.write("backgrounds/forest.png", MediaSource::Bytes { name: "forest.png", bytes: PICTURE }).unwrap();
        let taken = update(&folder, |locked| locked.save(staged, &manifest_json("builtin.forest", "1.0.0"), None, true));
        assert!(matches!(taken, Err(ThemePackageError::Theme(ThemeError::ReservedId(_)))), "{taken:?}");
        assert!(matches!(remove(&folder, DEFAULT_THEME_ID), Err(ThemePackageError::Theme(ThemeError::ReservedId(_)))));
        assert!(matches!(update(&folder, |locked| locked.package(DEFAULT_THEME_ID).map(|_| ())), Err(ThemePackageError::Theme(ThemeError::ReservedId(_)))));
        let root = carrying(&saved(&temp("reserved-from"), "custom.forest-1", "1.0.0"));
        fs::write(root.join(QUIZ_THEME_FOLDER).join(THEME_JSON), manifest_json(DEFAULT_THEME_ID, "99.0.0")).unwrap();
        assert_eq!(install_carried(&root, Some(DEFAULT_THEME_ID), &folder).unwrap(), None);
        assert!(!folder.join(DEFAULT_THEME_ID).exists());
        assert_eq!(package_for(Some(DEFAULT_THEME_ID), Some(&folder), &root), None);
    }

    #[test]
    fn a_package_missing_a_file_or_too_large_is_not_written() {
        let folder = temp("incomplete");
        let failed = update(&folder, |locked| locked.save(Staged::new(&folder)?, &manifest_json("custom.forest-1", "1.0.0"), None, true));
        assert!(matches!(failed, Err(ThemePackageError::MissingFile(_))), "{failed:?}");
        let staged = Staged::new(&folder).unwrap();
        assert!(matches!(staged.write("../x.png", MediaSource::Bytes { name: "x.png", bytes: PICTURE }), Err(ThemePackageError::LeadsOut(_))));
        let big = vec![0u8; MAX_FONT_BYTES as usize + 1];
        assert!(matches!(staged.write("fonts/a.woff2", MediaSource::Bytes { name: "a.woff2", bytes: &big }), Err(ThemePackageError::TooLarge { .. })));
        drop(staged);
        assert_eq!(listing(&folder), [".lock"], "nothing is left behind but the lock file");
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
    fn a_deleted_theme_is_gone_and_stays_gone() {
        let folder = temp("delete");
        saved(&folder, "custom.forest-1", "1.0.0");
        // A copy set aside earlier that could not be deleted then (Windows).
        let old = folder.join(aside_name(TRASH_PREFIX, "custom.forest-1~"));
        fs::create_dir_all(&old).unwrap();
        remove(&folder, "custom.forest-1").unwrap();
        saved(&folder, "custom.sea-1", "1.0.0");
        let ids: Vec<String> = installed_themes(&builtin(), &folder).unwrap().themes.into_iter().map(|theme| theme.id).collect();
        assert_eq!(ids, [DEFAULT_THEME_ID, "custom.sea-1"]);
        assert!(matches!(remove(&folder, "custom.forest-1"), Err(ThemePackageError::NotInstalled(_))));
        assert_eq!(listing(&folder), [".lock", "custom.sea-1"]);
    }

    #[test]
    fn a_change_that_stopped_halfway_is_mended() {
        let folder = temp("mend");
        let package = saved(&folder, "custom.forest-1", "1.0.0");
        // Set aside for a change that stopped before its new package took the place.
        fs::rename(&package, folder.join(aside_name(TRASH_PREFIX, "custom.forest-1~"))).unwrap();
        // A package a writer is writing now stays; one left long ago goes.
        let writing = Staged::new(&folder).unwrap();
        let left = folder.join(aside_name(INCOMING_PREFIX, ""));
        fs::create_dir_all(&left).unwrap();
        aged(&left, 2 * LEFTOVER_AGE);
        assert_eq!(installed_themes(&builtin(), &folder).unwrap().themes.len(), 1, "a reader sees it missing until the folder is mended");
        mend(&folder).unwrap();
        assert_eq!(installed_themes(&builtin(), &folder).unwrap().themes.len(), 2);
        saved(&folder, "custom.sea-1", "1.0.0");
        assert_eq!(installed_themes(&builtin(), &folder).unwrap().themes.len(), 3);
        assert!(writing.dir.is_dir());
        assert!(!left.exists());
        drop(writing);
        assert_eq!(listing(&folder), [".lock", "custom.forest-1", "custom.sea-1"]);
    }

    #[test]
    fn nothing_changes_while_a_show_runs() {
        let folder = temp("show");
        let package = saved(&folder, "custom.forest-1", "1.0.0");
        let root = carrying(&saved(&temp("show-from"), "custom.forest-1", "1.0.1"));
        let hold = hold_for_show(&folder).unwrap();
        assert!(show_running(&folder));
        assert!(matches!(hold_for_show(&folder), Err(ThemePackageError::ShowRunning)));
        assert!(matches!(remove(&folder, "custom.forest-1"), Err(ThemePackageError::ShowRunning)));
        assert!(matches!(install_carried(&root, Some("custom.forest-1"), &folder), Err(ThemePackageError::ShowRunning)));
        assert!(installed(&folder, "custom.forest-1").is_some(), "reading goes on");
        let staged = Staged::new(&folder).unwrap();
        assert!(matches!(staged.write("backgrounds/x.png", MediaSource::Bytes { name: "x.png", bytes: PICTURE }), Err(ThemePackageError::ShowRunning)), "a copy stops once a show begins");
        drop(staged);
        drop(hold);
        assert!(!show_running(&folder));
        assert_eq!(install_carried(&root, Some("custom.forest-1"), &folder).unwrap().unwrap().1, Outcome::Updated);
        assert_eq!(read_package(&package).unwrap().source.manifest.version, [1, 0, 1]);
    }

    #[test]
    fn a_change_waiting_for_the_folder_while_a_show_begins_is_refused() {
        let folder = temp("show-race");
        saved(&folder, "custom.forest-1", "1.0.0");
        let reader = File::open(folder.join(LOCK_FILE)).unwrap();
        reader.lock_shared().unwrap();
        let (looked, has_looked) = std::sync::mpsc::channel();
        std::thread::scope(|scope| {
            let change = scope.spawn(|| {
                let staged = Staged::new(&folder).unwrap();
                staged.write("backgrounds/forest.png", MediaSource::Bytes { name: "forest.png", bytes: PICTURE }).unwrap();
                looked.send(()).unwrap();
                update(&folder, |locked| locked.save(staged, &manifest_json("custom.forest-1", "1.0.1"), None, true))
            });
            has_looked.recv().unwrap();
            std::thread::sleep(Duration::from_millis(100));
            let hold = hold_for_show(&folder).unwrap();
            reader.unlock().unwrap();
            assert!(matches!(change.join().unwrap(), Err(ThemePackageError::ShowRunning)));
            drop(hold);
        });
        assert_eq!(read_package(&folder.join("custom.forest-1")).unwrap().source.manifest.version, [1, 0, 0]);
    }

    #[test]
    fn themes_a_packaged_ai_app_saved_in_its_copy_are_taken() {
        let (shadow, folder) = (temp("shadow"), temp("real"));
        saved_as(&shadow, "custom.forest-1", "1.0.1", true);
        saved(&shadow, "custom.sea-1", "1.0.0");
        saved_as(&folder, "custom.sea-1", "1.0.0", true);
        fs::create_dir_all(shadow.join("custom.broken-1")).unwrap();
        let mut refused = BTreeSet::new();
        // While the AI app's server changes its copy, nothing is taken from it.
        let server = File::options().write(true).open(shadow.join(LOCK_FILE)).unwrap();
        server.lock().unwrap();
        assert!(adopt(&shadow, &folder, &mut refused).is_empty());
        server.unlock().unwrap();

        let mut adopted: Vec<(String, Outcome)> = adopt(&shadow, &folder, &mut refused).into_iter().map(|(id, outcome)| (id, outcome.unwrap())).collect();
        adopted.sort_by(|a, b| a.0.cmp(&b.0));
        assert_eq!(adopted, [("custom.forest-1".into(), Outcome::Added), ("custom.sea-1".into(), Outcome::Kept)]);
        assert!(read_package(&folder.join("custom.forest-1")).unwrap().made_here, "made by the AI app's server here");
        assert_eq!(listing(&shadow), [".lock", "custom.broken-1"], "what was taken is gone from the copy");
        assert!(adopt(&shadow, &folder, &mut refused).is_empty());
    }

    #[test]
    fn a_design_that_does_not_fit_is_not_copied_and_is_taken_once_there_is_room() {
        let (shadow, folder) = (temp("shadow-full"), temp("real-full"));
        for n in 0..MAX_THEMES {
            let id = format!("custom.t{n}-1");
            update(&folder, |locked| locked.save(Staged::new(&folder)?, &serde_json::json!({ "format": 1, "id": id, "version": "1.0.0", "name": { "cs": "T", "en": "T" } }).to_string(), None, false)).unwrap();
        }
        saved_as(&shadow, "custom.forest-1", "1.0.0", true);
        let mut refused = BTreeSet::new();
        let adopted = adopt(&shadow, &folder, &mut refused);
        assert!(matches!(adopted.as_slice(), [(_, Err(ThemePackageError::TooManyThemes))]), "{adopted:?}");
        assert!(listing(&folder).iter().all(|name| !name.starts_with(INCOMING_PREFIX)));
        assert!(refused.is_empty(), "tried again next time: room is looked at before anything is copied");
        assert!(shadow.join("custom.forest-1").is_dir(), "it stays for when there is room");
        remove(&folder, "custom.t0-1").unwrap();
        let adopted = adopt(&shadow, &folder, &mut refused);
        assert!(matches!(adopted.as_slice(), [(_, Ok(Outcome::Added))]), "{adopted:?}");
    }

    #[test]
    fn a_broken_design_made_here_gives_way_to_a_whole_copy_and_keeps_its_mark() {
        let folder = temp("mine-broken");
        let mine = saved_as(&folder, "custom.forest-1", "1.0.0", true);
        fs::remove_file(mine.join(&read_package(&mine).unwrap().files[0])).unwrap();
        let root = carrying(&saved(&temp("theirs-newer"), "custom.forest-1", "1.0.1"));
        assert_eq!(install_carried(&root, Some("custom.forest-1"), &folder).unwrap(), Some(("custom.forest-1".into(), Outcome::Updated)));
        assert!(read_package(&mine).unwrap().made_here, "still the quizmaster's own");
        let newer = carrying(&saved(&temp("theirs-newest"), "custom.forest-1", "9.0.0"));
        assert_eq!(install_carried(&newer, Some("custom.forest-1"), &folder).unwrap(), Some(("custom.forest-1".into(), Outcome::Kept)));
    }

    #[test]
    fn of_two_copies_set_aside_the_newer_comes_back() {
        for n in 0..8 {
            let folder = temp("two-aside");
            for version in ["2.0.0", "1.0.0"] {
                let package = saved(&temp("two-aside-from"), "custom.forest-1", version);
                fs::rename(&package, folder.join(aside_name(TRASH_PREFIX, "custom.forest-1~"))).unwrap();
            }
            mend(&folder).unwrap();
            assert_eq!(read_package(&folder.join("custom.forest-1")).unwrap().source.manifest.version, [2, 0, 0], "round {n}");
            assert_eq!(listing(&folder), [".lock", "custom.forest-1"]);
        }
    }

    #[test]
    fn a_manifest_near_its_limit_keeps_its_names_in_the_place_of_one_installed() {
        let folder = temp("near-limit");
        saved(&folder, "custom.forest-1", "1.0.0");
        let mut json: serde_json::Value = serde_json::from_str(&manifest_json("custom.forest-1", "1.0.1")).unwrap();
        json["notes"] = "".into();
        // A few bytes short of the limit: the names a replacing package gets would take it past.
        let room = MAX_THEME_JSON_BYTES - json.to_string().len() - 5;
        json["notes"] = "x".repeat(room).into();
        let theirs = temp("near-limit-theirs");
        let staged = Staged::new(&theirs).unwrap();
        staged.write("backgrounds/forest.png", MediaSource::Bytes { name: "forest.png", bytes: PICTURE }).unwrap();
        update(&theirs, |locked| locked.save(staged, &json.to_string(), None, false)).unwrap();
        let root = carrying(&theirs.join("custom.forest-1"));
        assert_eq!(install_carried(&root, Some("custom.forest-1"), &folder).unwrap(), Some(("custom.forest-1".into(), Outcome::Updated)));
        let installed = read_package(&folder.join("custom.forest-1")).unwrap();
        assert_eq!(installed.source.manifest.version, [1, 0, 1]);
        assert_eq!(installed.files, ["backgrounds/forest.png"]);
    }

    #[test]
    fn a_copy_that_waits_to_go_back_is_kept_and_nothing_takes_its_place() {
        let tagged = aside_name(TRASH_PREFIX, "custom.forest-1~");
        assert!(!leftover_goes(&tagged, true, || true), "kept for the next time");
        assert!(leftover_goes(&tagged, false, || false));
        assert!(leftover_goes(&aside_name(TRASH_PREFIX, ""), false, || false));
        assert!(leftover_goes(&aside_name(INCOMING_PREFIX, ""), false, || true));
        assert!(!leftover_goes(&aside_name(INCOMING_PREFIX, ""), false, || false), "maybe still being written");
        assert!(!leftover_goes("custom.forest-1", false, || true));

        // While such a copy waits (here: set aside after the change looked), a quiz's copy does not take its place.
        let folder = temp("waits");
        let mine = saved_as(&folder, "custom.forest-1", "1.0.0", true);
        let root = carrying(&saved(&temp("waits-theirs"), "custom.forest-1", "1.0.1"));
        let staged = Staged::new(&folder).unwrap();
        staged.write("backgrounds/forest.png", MediaSource::Bytes { name: "forest.png", bytes: PICTURE }).unwrap();
        let outcome = update(&folder, |locked| {
            fs::rename(&mine, folder.join(&tagged)).unwrap();
            assert!(matches!(locked.package("custom.forest-1"), Err(ThemePackageError::PuttingBack(_))), "not \"no such design\"");
            locked.save(staged, &read_package(&carried(&root).unwrap()).unwrap().json, None, false)
        });
        assert!(matches!(outcome, Err(ThemePackageError::PuttingBack(_))), "{outcome:?}");
        // Nor another theme, whose name the one waiting could share.
        let outcome = update(&folder, |locked| {
            fs::rename(folder.join("custom.forest-1"), folder.join(aside_name(TRASH_PREFIX, "custom.forest-1~"))).unwrap();
            let staged = Staged::new(&folder)?;
            staged.write("backgrounds/forest.png", MediaSource::Bytes { name: "forest.png", bytes: PICTURE })?;
            locked.save(staged, &manifest_json("custom.sea-1", "1.0.0"), None, true)
        });
        assert!(matches!(outcome, Err(ThemePackageError::PuttingBack(_))), "{outcome:?}");
    }

    #[test]
    fn installing_puts_back_a_copy_waiting_set_aside_first() {
        let folder = temp("waits-install");
        let mine = saved_as(&folder, "custom.forest-1", "1.0.0", true);
        // Left so by a change that stopped between its two renames; its files are free again.
        fs::rename(&mine, folder.join(aside_name(TRASH_PREFIX, "custom.forest-1~"))).unwrap();
        let other = carrying(&saved(&temp("waits-install-other"), "custom.sea-1", "1.0.0"));
        assert_eq!(install_carried(&other, Some("custom.sea-1"), &folder).unwrap(), Some(("custom.sea-1".into(), Outcome::Added)));
        assert!(read_package(&mine).unwrap().made_here, "back in place");
        fs::rename(&mine, folder.join(aside_name(TRASH_PREFIX, "custom.forest-1~"))).unwrap();
        has_room(&folder, "", 1).unwrap();
        assert!(mine.is_dir(), "put back before the room is looked at");
    }

    #[test]
    fn a_file_whose_extension_leaves_no_room_for_a_token_keeps_its_name() {
        let ext = "x".repeat(MAX_NAME_BYTES - 17);
        let odd = format!("data/a.{ext}");
        let package_of = |version: &str| {
            let from = temp("long-ext");
            let mut json: serde_json::Value = serde_json::from_str(&manifest_json("custom.forest-1", version)).unwrap();
            json["data"] = odd.clone().into();
            let staged = Staged::new(&from).unwrap();
            staged.write("backgrounds/forest.png", MediaSource::Bytes { name: "forest.png", bytes: PICTURE }).unwrap();
            staged.write(&odd, MediaSource::Bytes { name: "a", bytes: b"data" }).unwrap();
            update(&from, |locked| locked.save(staged, &json.to_string(), None, false)).unwrap();
            carrying(&from.join("custom.forest-1"))
        };
        let folder = temp("long-ext-installed");
        install_carried(&package_of("1.0.0"), Some("custom.forest-1"), &folder).unwrap();
        assert_eq!(install_carried(&package_of("1.0.1"), Some("custom.forest-1"), &folder).unwrap(), Some(("custom.forest-1".into(), Outcome::Updated)));
        let installed = read_package(&folder.join("custom.forest-1")).unwrap();
        assert!(installed.files.contains(&odd), "{:?}", installed.files);
        assert!(installed.files.iter().any(|file| file.starts_with("backgrounds/forest-")), "{:?}", installed.files);
    }

    #[test]
    fn a_half_deleted_copy_set_aside_never_comes_back() {
        let folder = temp("half-trash");
        let package = saved(&folder, "custom.forest-1", "1.0.0");
        let aside = folder.join(aside_name(TRASH_PREFIX, "custom.forest-1~"));
        fs::rename(&package, &aside).unwrap();
        fs::remove_file(aside.join(THEME_JSON)).unwrap();
        mend(&folder).unwrap();
        assert!(!package.exists());
        assert_eq!(listing(&folder), [".lock"]);
    }

    #[test]
    fn a_newer_package_installed_over_one_gets_new_file_names() {
        let folder = temp("fresh-names");
        let old = read_package(&saved(&folder, "custom.forest-1", "1.0.0")).unwrap();
        let root = carrying(&saved(&temp("fresh-theirs"), "custom.forest-1", "1.0.1"));
        // A file named as the theme's id leaves the id as it is.
        fs::write(root.join(QUIZ_THEME_FOLDER).join("custom.forest-1"), "junk").unwrap();
        assert_eq!(install_carried(&root, Some("custom.forest-1"), &folder).unwrap(), Some(("custom.forest-1".into(), Outcome::Updated)));
        let new = read_package(&folder.join("custom.forest-1")).unwrap();
        assert_eq!(new.files.len(), 1);
        assert_ne!(new.files, old.files, "a window that cached the old file by name shows the new one");
        assert_eq!(listing(&folder), [".lock", "custom.forest-1"]);
        assert!(!new.folder.join("custom.forest-1").exists() && listing(&new.folder).len() == 2, "a file only the id names is left behind");
        assert!(new.files[0].starts_with("backgrounds/forest-") && new.files[0].ends_with(".png"), "{:?}", new.files);
        assert_eq!(fs::read(new.folder.join(&new.files[0])).unwrap(), PICTURE);
        // Installed again elsewhere, the name keeps one token, not one more each time.
        let again = temp("fresh-again");
        saved(&again, "custom.forest-1", "1.0.0");
        install_carried(&carrying(&new.folder), Some("custom.forest-1"), &again).unwrap();
        let name = &read_package(&again.join("custom.forest-1")).unwrap().files[0];
        assert_eq!(name.len(), new.files[0].len(), "{name}");
    }

    #[test]
    fn ids_and_paths_a_folder_cannot_have_are_refused() {
        let folder = temp("device-names");
        let json = serde_json::json!({ "format": 1, "id": "con.x", "version": "1.0.0", "name": { "cs": "T", "en": "T" } }).to_string();
        assert!(update(&folder, |locked| locked.save(Staged::new(&folder)?, &json, None, false)).is_err());
        assert!(matches!(remove(&folder, "con.x"), Err(ThemePackageError::NotInstalled(_))));
        let staged = Staged::new(&folder).unwrap();
        assert!(matches!(staged.write("a/b/c/d/e.png", MediaSource::Bytes { name: "e.png", bytes: PICTURE }), Err(ThemePackageError::LeadsOut(_))));
        staged.write("a/b/c/e.png", MediaSource::Bytes { name: "e.png", bytes: PICTURE }).unwrap();
        let near = format!("backgrounds/{}", "a".repeat(MAX_NAME_BYTES - 4));
        let placed = staged.place(&near, "png", MediaSource::Bytes { name: "a.png", bytes: PICTURE }).unwrap();
        assert!(placed.rsplit('/').next().unwrap().len() <= MAX_NAME_BYTES, "{placed}");
        let long = format!("backgrounds/{}.png", "a".repeat(MAX_NAME_BYTES));
        assert!(matches!(staged.write(&long, MediaSource::Bytes { name: "a.png", bytes: PICTURE }), Err(ThemePackageError::LeadsOut(_))));
    }

    #[test]
    fn what_reads_as_a_package_file_is_what_installs() {
        // The manifest in another case is the manifest where case is ignored; a hidden name is the app's.
        for file in ["theme.JSON", "Theme.Json", "theme.j\u{17f}on", ".bg.png", "backgrounds/.bg.png", ".made-here"] {
            assert!(!is_package_file(file), "{file}");
        }
        assert!(is_package_file("backgrounds/bg.png"));
        let (from, to) = (temp("dot-from"), temp("dot-to"));
        let package = saved(&from, "custom.dot-1", "1.0.0");
        let mut json: serde_json::Value = serde_json::from_str(&manifest_json("custom.dot-1", "1.0.0")).unwrap();
        json["backgrounds"]["default"] = ".bg.png".into();
        fs::write(package.join(".bg.png"), PICTURE).unwrap();
        fs::write(package.join(THEME_JSON), json.to_string()).unwrap();
        assert!(matches!(read_package(&package), Err(ThemePackageError::LeadsOut(_))), "refused where it is read, not only where it installs");
        let staged = Staged::new(&to).unwrap();
        assert!(matches!(staged.write("theme.JSON", MediaSource::Bytes { name: "theme.JSON", bytes: b"{}" }), Err(ThemePackageError::LeadsOut(_))));
    }

    #[test]
    fn a_saved_manifest_never_writes_into_a_file_of_the_installed_package() {
        let folder = temp("manifest-link");
        let installed = saved(&folder, "custom.link-1", "1.0.0");
        let before = fs::read_to_string(installed.join(THEME_JSON)).unwrap();
        // Another name of the installed manifest, to see it after the swap.
        let kept = temp("manifest-link-kept").join("theme.json");
        fs::hard_link(installed.join(THEME_JSON), &kept).unwrap();
        // As linking the package's files from the installed one does with the manifest where case is ignored.
        let staged = Staged::new(&folder).unwrap();
        fs::hard_link(installed.join(THEME_JSON), staged.dir.join(THEME_JSON)).unwrap();
        let from = read_package(&installed).unwrap();
        update(&folder, |locked| locked.save(staged, &manifest_json("custom.link-1", "1.0.1"), Some(&from), false)).unwrap();
        assert_eq!(read_package(&folder.join("custom.link-1")).unwrap().source.manifest.version, [1, 0, 1]);
        assert_eq!(fs::read_to_string(&kept).unwrap(), before, "the installed manifest was written through a link");
    }

    #[test]
    fn a_show_begins_soon_though_a_change_holds_the_folder() {
        let folder = temp("show-waits-a-little");
        saved(&folder, "custom.forest-1", "1.0.0");
        // A change that does not end, as of another process.
        let change = File::open(folder.join(LOCK_FILE)).unwrap();
        change.lock().unwrap();
        let began = std::time::Instant::now();
        let hold = hold_for_show(&folder).unwrap();
        assert!(hold.change_running);
        // About 2 s of tries, 10 ms apart; Windows sleeps in steps of about 16 ms.
        assert!(began.elapsed() < Duration::from_secs(5), "waited {:?}", began.elapsed());
        assert!(show_running(&folder));
    }

    #[test]
    fn mending_never_waits_for_a_busy_folder() {
        let folder = temp("mend-busy");
        let package = saved(&folder, "custom.forest-1", "1.0.0");
        fs::rename(&package, folder.join(aside_name(TRASH_PREFIX, "custom.forest-1~"))).unwrap();
        let other = File::options().write(true).open(folder.join(LOCK_FILE)).unwrap();
        other.lock().unwrap();
        mend(&folder).unwrap();
        assert!(!package.exists(), "left for the next change");
        other.unlock().unwrap();
        mend(&folder).unwrap();
        assert!(package.exists());
    }

    #[test]
    fn the_folder_takes_only_so_many_themes() {
        let folder = temp("room");
        for n in 0..MAX_THEMES {
            fs::create_dir_all(folder.join(format!("custom.t-{n}"))).unwrap();
        }
        let staged = Staged::new(&folder).unwrap();
        staged.write("backgrounds/forest.png", MediaSource::Bytes { name: "forest.png", bytes: PICTURE }).unwrap();
        let full = update(&folder, |locked| locked.save(staged, &manifest_json("custom.forest-1", "1.0.0"), None, true));
        assert!(matches!(full, Err(ThemePackageError::TooManyThemes)), "{full:?}");
        // One of them can still change.
        let staged = Staged::new(&folder).unwrap();
        staged.write("backgrounds/forest.png", MediaSource::Bytes { name: "forest.png", bytes: PICTURE }).unwrap();
        update(&folder, |locked| locked.save(staged, &manifest_json("custom.t-0", "1.0.0"), None, true)).unwrap();
    }

    #[test]
    fn a_quiz_saved_again_carries_the_newer_of_the_installed_and_the_brought_design() {
        let (folder, from) = (temp("for"), temp("for-from"));
        let root = carrying(&saved(&from, "custom.forest-1", "1.0.3"));
        assert_eq!(package_for(Some("custom.forest-1"), Some(&folder), &root), Some(root.join(QUIZ_THEME_FOLDER)), "not installed here");
        assert_eq!(package_for(Some("custom.forest-1"), None, &root), Some(root.join(QUIZ_THEME_FOLDER)));
        assert_eq!(package_for(Some("custom.other-1"), Some(&folder), &root), None, "the quiz is in another theme");
        let older = saved(&folder, "custom.forest-1", "1.0.2");
        assert_eq!(package_for(Some("custom.forest-1"), Some(&folder), &root), Some(root.join(QUIZ_THEME_FOLDER)));
        saved(&folder, "custom.forest-1", "1.0.3");
        assert_eq!(package_for(Some("custom.forest-1"), Some(&folder), &root), Some(older.clone()));
        assert_eq!(package_for(None, Some(&folder), &root), None);
        // A design made here is the one carried, as it is the one this computer shows.
        saved_as(&folder, "custom.forest-1", "1.0.1", true);
        assert_eq!(package_for(Some("custom.forest-1"), Some(&folder), &root), Some(older));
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
                locked.save(Staged::new(folder)?, &manifest.to_json(), Some(&read), true)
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
        assert_eq!(fs::read(folder.join("custom.forest-1/backgrounds/forest.png")).unwrap(), PICTURE);
    }
}
