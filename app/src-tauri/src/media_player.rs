//! The Director's media player and sound board (spec SN-7): a library of
//! media files and the board's pads, kept per computer in the app's data
//! folder and shared by every quiz. Files are copied in, so the library
//! keeps working when the originals move, and removing one from the list
//! deletes the copy. What plays is no show state, so it is not journaled
//! (`quiz_core::MediaPlayer`); the windows hear of it by events. The
//! player's volume, kept with the library, is the level everything the
//! show plays sounds at, set while it plays; the voice, the show's effects
//! and its music each have a level of their own under it (`SoundLevels`),
//! which the quizmaster sets in the Director during a show.
//!
//! Lock order: `MediaState::imports`, then `MediaState::library`, and
//! `MediaState::player_file` before `MediaState::library`. Files are copied
//! holding only `imports`, so the board and the player answer while a big
//! video comes in.

use crate::app_file::{AppFile, SettingsLost};
use crate::error::{AppError, CmdResult};
use crate::dialogs::{self, Picker};
use crate::{app_log, folder_prefix, now_ms, off_ui, DiskWork};
use quiz_core::{
    is_safe_reference, BoardChange, MediaKind, MediaPlayer, NowPlaying, PlayerCommand, SoundBoard, MAX_DROPPED_MB, MAX_PLAYER_VOLUME, MEDIA_PREFIX,
};
use quiz_file::{FileAction, MediaSource};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Emitter, Manager, State, Window};
use ts_rs::TS;

/// The library's folder in the app's data folder: its files in `media/`, the board beside them.
pub const LIBRARY_FOLDER: &str = "library";
const BOARD_FILE: &str = "soundboard.json";
const PLAYER_FILE: &str = "player.json";
/// The header that names a file dropped into the window (percent-encoded, as headers are ASCII).
pub(crate) const DROPPED_NAME_HEADER: &str = "file-name";
/// How long a new volume waits before it is kept, so that the steps of one
/// drag of the slider, which come faster than a disk writes, are written once.
const KEEP_VOLUME_AFTER: Duration = Duration::from_millis(250);

pub struct MediaState {
    root: PathBuf,
    /// Where the sound board is kept; held while it is written.
    board_file: Mutex<AppFile>,
    /// Where the player's volume is kept; held while it is written.
    player_file: Mutex<AppFile>,
    /// Why the sound board or the volume as they were left are not in the app, when a file could not be read.
    settings_error: Option<SettingsLost>,
    /// The volume changed since it was last kept.
    volume_changed: AtomicBool,
    /// Held while files come into the library or leave it, so each change
    /// lists the folder after the one before.
    file_changes: Mutex<()>,
    /// Never held while the disk works, so the commands that only read or
    /// play it run on the windows' thread. Taken after the files above.
    library: Mutex<Library>,
}

struct Library {
    /// The media files in the library (`media/<name>`), in the order the list shows them.
    files: Vec<String>,
    board: SoundBoard,
    player: MediaPlayer,
    settings: PlayerSettings,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PlayerSettings {
    /// Percent, 0 to `MAX_PLAYER_VOLUME`.
    #[serde(default = "full_volume")]
    volume: u8,
    #[serde(default, deserialize_with = "lenient_levels")]
    levels: SoundLevels,
}

impl Default for PlayerSettings {
    fn default() -> Self {
        PlayerSettings { volume: full_volume(), levels: SoundLevels::default() }
    }
}

impl PlayerSettings {
    /// The settings with each volume at most `MAX_PLAYER_VOLUME` (a file edited by hand).
    fn bounded(self) -> PlayerSettings {
        let bound = |volume: u8| volume.min(MAX_PLAYER_VOLUME);
        let SoundLevels { voice, effects, music } = self.levels;
        PlayerSettings { volume: bound(self.volume), levels: SoundLevels { voice: bound(voice), effects: bound(effects), music: bound(music) } }
    }
}

/// How loud the voice that reads out, the show's effects and its music
/// play, each in percent of the player's volume, 0 to `MAX_PLAYER_VOLUME`:
/// the quizmaster's per computer, over what the quiz's own sound settings say.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct SoundLevels {
    #[serde(default = "full_volume", deserialize_with = "lenient_level")]
    pub voice: u8,
    #[serde(default = "full_volume", deserialize_with = "lenient_level")]
    pub effects: u8,
    #[serde(default = "full_volume", deserialize_with = "lenient_level")]
    pub music: u8,
}

/// The levels as written, each read on its own (`lenient_level`); levels
/// that are no object (a list too, which serde would read by position) are
/// full, and the volume beside them stays.
fn lenient_levels<'de, D: serde::Deserializer<'de>>(deserializer: D) -> Result<SoundLevels, D::Error> {
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(if value.is_object() { serde_json::from_value(value).unwrap_or_default() } else { SoundLevels::default() })
}

/// A level as written, rounded and held to 0 to `MAX_PLAYER_VOLUME`; what
/// is no number (null, a word) is full, so that one bad level loses
/// neither the others nor the player's volume. A file that is no JSON at
/// all (a number past what JSON reads, as 1e309) is still lost whole, as
/// any settings file is (`AppFile`).
fn lenient_level<'de, D: serde::Deserializer<'de>>(deserializer: D) -> Result<u8, D::Error> {
    let value = serde_json::Value::deserialize(deserializer)?;
    let level = value.as_f64().filter(|level| level.is_finite());
    Ok(level.map_or(full_volume(), |level| level.round().clamp(0.0, f64::from(MAX_PLAYER_VOLUME)) as u8))
}

impl Default for SoundLevels {
    fn default() -> Self {
        SoundLevels { voice: full_volume(), effects: full_volume(), music: full_volume() }
    }
}

/// What a level of `SoundLevels` is for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum SoundChannel {
    Voice,
    Effects,
    Music,
}

impl SoundLevels {
    fn level_mut(&mut self, channel: SoundChannel) -> &mut u8 {
        match channel {
            SoundChannel::Voice => &mut self.voice,
            SoundChannel::Effects => &mut self.effects,
            SoundChannel::Music => &mut self.music,
        }
    }
}

fn full_volume() -> u8 {
    MAX_PLAYER_VOLUME
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct MediaLibrary {
    /// The library's folder, ending with a path separator, so the windows
    /// can append a file's reference to it.
    pub root: String,
    pub files: Vec<LibraryFile>,
    /// The sound board or the volume could not be read as they were left,
    /// so the board started empty or the volume full.
    pub settings_error: Option<SettingsLost>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct LibraryFile {
    pub reference: String,
    pub kind: MediaKind,
}

impl MediaState {
    /// The library in `root` as it was left. A board or volume file that
    /// cannot be read is kept aside and the board starts empty, the volume full.
    pub fn open(root: PathBuf) -> MediaState {
        let files = media_files(&root);
        let (board_file, board) = AppFile::load::<SoundBoard>(root.join(BOARD_FILE));
        let (player_file, settings) = AppFile::load::<PlayerSettings>(root.join(PLAYER_FILE));
        for (what, file) in [("sound board", &board_file), ("player volume", &player_file)] {
            if let Some(lost) = file.lost() {
                app_log::note(&format!("{what} not read: {} (kept as {:?})", lost.detail, lost.kept_as));
            }
        }
        let settings_error = board_file.lost().or(player_file.lost()).cloned();
        let board = board.normalized(&files);
        let settings = settings.bounded();
        let library = Mutex::new(Library { files, board, player: MediaPlayer::default(), settings });
        MediaState {
            root,
            board_file: Mutex::new(board_file),
            player_file: Mutex::new(player_file),
            settings_error,
            volume_changed: AtomicBool::new(false),
            file_changes: Mutex::new(()),
            library,
        }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    fn view(&self, library: &Library) -> MediaLibrary {
        let files = library.files.iter().filter_map(|reference| Some(LibraryFile { reference: reference.clone(), kind: MediaKind::of(reference)? })).collect();
        MediaLibrary { root: folder_prefix(&self.root), files, settings_error: self.settings_error.clone() }
    }

    /// Lists the library's files again after some came or went, tells the
    /// windows and keeps the board. The caller holds `file_changes`.
    fn files_changed(&self, app: &AppHandle) -> CmdResult<()> {
        let listed = media_files(&self.root);
        {
            let mut library = self.library.lock().unwrap();
            let Library { files, board, player, .. } = &mut *library;
            *files = listed;
            board.library_changed(files);
            player.library_changed(files);
            let _ = app.emit("media-library", self.view(&library));
            let _ = app.emit("media-playing", MediaNow::of(&library.player));
            let _ = app.emit("sound-board", &library.board);
        }
        self.keep_board()
    }

    /// Writes the board as it is now. Each write reads the board once the
    /// file is its own, so the last one keeps the newest.
    fn keep_board(&self) -> CmdResult<()> {
        let file = self.board_file.lock().unwrap();
        let board = self.library.lock().unwrap().board.clone();
        file.store(&board)
    }

    /// Sets the player's volume, at most `MAX_PLAYER_VOLUME` percent, and
    /// `tell`s it holding the lock, so the windows hear the volumes in the
    /// order they were set. True when it was kept before, so this change is
    /// the one to keep it again; the changes after it, till then, are kept with it.
    fn set_volume(&self, volume: u8, tell: impl FnOnce(u8)) -> bool {
        self.change_settings(|settings| settings.volume = volume, |settings| tell(settings.volume))
    }

    /// Sets the level of `channel` as `set_volume` sets the player's volume.
    fn set_level(&self, channel: SoundChannel, level: u8, tell: impl FnOnce(SoundLevels)) -> bool {
        self.change_settings(|settings| *settings.levels.level_mut(channel) = level, |settings| tell(settings.levels))
    }

    /// Changes the player's settings with `change`, bounded, and `tell`s
    /// them holding the lock; true when this change is the one to keep them.
    fn change_settings(&self, change: impl FnOnce(&mut PlayerSettings), tell: impl FnOnce(&PlayerSettings)) -> bool {
        let mut library = self.library.lock().unwrap();
        change(&mut library.settings);
        library.settings = library.settings.bounded();
        tell(&library.settings);
        !self.volume_changed.swap(true, Ordering::SeqCst)
    }

    /// Writes the volume as it is now, for every change since it was last written.
    fn keep_volume(&self) -> CmdResult<()> {
        let file = self.player_file.lock().unwrap();
        // Cleared before the volume is read: a change after the read keeps itself.
        self.volume_changed.store(false, Ordering::SeqCst);
        let settings = self.library.lock().unwrap().settings;
        file.store(&settings)
    }
}

/// The media files in the library at `root`, sorted by name whatever its case.
fn media_files(root: &Path) -> Vec<String> {
    let entries = std::fs::read_dir(root.join(MEDIA_PREFIX)).into_iter().flatten().flatten();
    let mut files: Vec<String> = entries
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_file()))
        .filter_map(|entry| entry.file_name().into_string().ok())
        .map(|name| format!("{MEDIA_PREFIX}{name}"))
        // Leaves out what is no media, and copies still coming in (`.part`).
        .filter(|reference| is_safe_reference(reference) && MediaKind::of(reference).is_some())
        .collect();
    files.sort_by_cached_key(|reference| (reference.to_lowercase(), reference.clone()));
    files
}

/// Copies `source`, named `name`, into the library at `root`.
fn import(root: &Path, name: &str, source: MediaSource) -> CmdResult<String> {
    of_kind(name, &MediaKind::ALL)?;
    Ok(quiz_file::import_media(root, source)?)
}

/// Refuses the file `name` unless it is one of `kinds`, by its extension.
pub(crate) fn of_kind(name: &str, kinds: &[MediaKind]) -> CmdResult<()> {
    match MediaKind::of(name) {
        Some(kind) if kinds.contains(&kind) => Ok(()),
        _ => Err(AppError::NotAMediaFile { name: name.to_string() }),
    }
}

/// The extensions of the media files of `kinds`, for a picker.
pub(crate) fn extensions(kinds: &[MediaKind]) -> Vec<&'static str> {
    kinds.iter().flat_map(|kind| kind.extensions().iter().copied()).collect()
}

/// The name of the file `path`, as it is copied in.
pub(crate) fn file_name(path: &Path) -> String {
    path.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default()
}

#[tauri::command]
pub fn media_library(state: State<MediaState>) -> MediaLibrary {
    state.view(&state.library.lock().unwrap())
}

/// Copies the files the quizmaster picks into the library and returns their
/// references in order (none when they cancel). Each file that can be
/// copied is; the first failure is reported after. Refused during a show
/// (`DiskWork`): the library is on the journal's disk.
#[tauri::command]
pub async fn media_add(app: AppHandle, window: Window, picker: Picker) -> CmdResult<Vec<String>> {
    let paths = dialogs::pick_files(window, picker, extensions(&MediaKind::ALL)).await?;
    if paths.is_empty() {
        return Ok(Vec::new());
    }
    off_ui(move || {
        let _disk = media_work(&app)?;
        let state = app.state::<MediaState>();
        let _one_at_a_time = state.file_changes.lock().unwrap();
        let mut added = Vec::new();
        let mut failed = None;
        for path in &paths {
            match import(&state.root, &file_name(path), MediaSource::File(path)) {
                Ok(reference) => added.push(reference),
                Err(e) => {
                    failed.get_or_insert(e);
                }
            }
        }
        state.files_changed(&app)?;
        failed.map_or(Ok(added), Err)
    })
    .await
}

/// Marks a copy into the media library as disk work; during a show it is
/// refused in words that say so.
fn media_work(app: &AppHandle) -> CmdResult<DiskWork<'_>> {
    DiskWork::begin(app).map_err(|error| if error == AppError::ShowRunning { AppError::MediaDuringShow } else { error })
}

/// The value of the header `name` of a request whose body is a file, which
/// the window percent-encodes (`api.ts`); empty when there is none.
pub(crate) fn header(request: &Request<'_>, name: &str) -> String {
    let encoded = request.headers().get(name).and_then(|value| value.to_str().ok()).unwrap_or_default();
    percent_encoding::percent_decode_str(encoded).decode_utf8_lossy().into_owned()
}

/// The bytes of a file dropped into a window, named `name`, copied, as
/// the request only lends them: at most `MAX_DROPPED_MB`, as a file that
/// large is copied whole.
pub(crate) fn dropped_bytes(request: &Request<'_>, name: &str) -> CmdResult<Vec<u8>> {
    let InvokeBody::Raw(bytes) = request.body() else { return Err(AppError::system("a dropped file comes as its bytes")) };
    if bytes.len() as u64 > MAX_DROPPED_MB << 20 {
        return Err(AppError::DroppedFileTooLarge { name: name.to_string(), mb: MAX_DROPPED_MB });
    }
    Ok(bytes.clone())
}

/// Copies a file dropped into the window, sent as its bytes with its name
/// in a header, into the library and returns its reference. Refused during
/// a show, as `media_add` is.
#[tauri::command]
pub async fn media_add_dropped(app: AppHandle, request: Request<'_>) -> CmdResult<String> {
    let name = header(&request, DROPPED_NAME_HEADER);
    // The import may wait for another one copying a large file
    // (`file_changes`): a copy waits off the async runtime, which the
    // show's commands use too.
    let bytes = dropped_bytes(&request, &name)?;
    off_ui(move || {
        let _disk = media_work(&app)?;
        let state = app.state::<MediaState>();
        let _one_at_a_time = state.file_changes.lock().unwrap();
        let reference = import(&state.root, &name, MediaSource::Bytes { name: &name, bytes: &bytes })?;
        state.files_changed(&app)?;
        Ok(reference)
    })
    .await
}

/// Removes a file from the library, deleting its copy, and from its pads.
#[tauri::command]
pub async fn media_remove(app: AppHandle, reference: String) -> CmdResult<()> {
    off_ui(move || {
        let state = app.state::<MediaState>();
        let _one_at_a_time = state.file_changes.lock().unwrap();
        if !state.library.lock().unwrap().files.contains(&reference) {
            return Err(AppError::NotInLibrary { reference });
        }
        let path = state.root.join(&reference);
        let removed = std::fs::remove_file(&path).map_err(|e| AppError::file(FileAction::Delete, &path, e));
        // Whatever happened to the file, the list shows what is there.
        state.files_changed(&app)?;
        removed
    })
    .await
}

#[tauri::command]
pub fn sound_board(state: State<MediaState>) -> SoundBoard {
    state.library.lock().unwrap().board.clone()
}

/// Changes the sound board and keeps it, off the windows' thread.
#[tauri::command]
pub async fn sound_board_change(app: AppHandle, change: BoardChange) -> CmdResult<()> {
    off_ui(move || {
        let state = app.state::<MediaState>();
        {
            let mut library = state.library.lock().unwrap();
            let Library { files, board, .. } = &mut *library;
            board.apply(change, files)?;
            let _ = app.emit("sound-board", &*board);
        }
        state.keep_board()
    })
    .await
}

/// What the media player plays, read on the show clock at `at_ms`. A window
/// counts on from there with a monotonic clock of its own: its wall
/// clock may stand apart from the show clock by any amount.
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct MediaNow {
    pub now: Option<NowPlaying>,
    pub at_ms: u64,
}

impl MediaNow {
    fn of(player: &MediaPlayer) -> MediaNow {
        MediaNow { now: player.now().cloned(), at_ms: now_ms() }
    }
}

/// What the media player plays, if anything.
#[tauri::command]
pub fn media_now(state: State<MediaState>) -> MediaNow {
    MediaNow::of(&state.library.lock().unwrap().player)
}

#[tauri::command]
pub fn media_control(app: AppHandle, state: State<MediaState>, command: PlayerCommand) -> CmdResult<()> {
    let at_ms = now_ms();
    let mut library = state.library.lock().unwrap();
    let Library { files, board, player, .. } = &mut *library;
    player.apply(command, board, files, at_ms)?;
    let _ = app.emit("media-playing", MediaNow::of(player));
    Ok(())
}

/// The projector's video `id` played to its end, which only the window
/// playing it can tell; the Director's timer is the fallback. One that no
/// longer plays changes nothing.
#[tauri::command]
pub fn media_ended(app: AppHandle, state: State<MediaState>, id: u64) -> CmdResult<()> {
    media_control(app, state, PlayerCommand::Ended { id })
}

/// The player's volume in percent.
#[tauri::command]
pub fn media_volume(state: State<MediaState>) -> u8 {
    state.library.lock().unwrap().settings.volume
}

/// Sets the player's volume, at most `MAX_PLAYER_VOLUME` percent; the
/// windows change what plays at once. It is kept for the next start a
/// moment later, off the main thread, with the changes that come meanwhile.
#[tauri::command]
pub async fn media_set_volume(app: AppHandle, state: State<'_, MediaState>, volume: u8) -> CmdResult<()> {
    let told = |volume| {
        let _ = app.emit("media-volume", volume);
    };
    if !state.set_volume(volume, told) {
        return Ok(());
    }
    keep_volumes(app).await
}

/// How loud the voice, the show's effects and its music play.
#[tauri::command]
pub fn sound_levels(state: State<MediaState>) -> SoundLevels {
    state.library.lock().unwrap().settings.levels
}

/// Sets the level of `channel`, at most `MAX_PLAYER_VOLUME` percent, as
/// `media_set_volume` sets the player's volume.
#[tauri::command]
pub async fn sound_set_level(app: AppHandle, state: State<'_, MediaState>, channel: SoundChannel, level: u8) -> CmdResult<()> {
    let told = |levels| {
        let _ = app.emit("sound-levels", levels);
    };
    if !state.set_level(channel, level, told) {
        return Ok(());
    }
    keep_volumes(app).await
}

/// Keeps the volumes a moment after a change, off the main thread, with the changes that come meanwhile.
async fn keep_volumes(app: AppHandle) -> CmdResult<()> {
    tauri::async_runtime::spawn_blocking(move || {
        thread::sleep(KEEP_VOLUME_AFTER);
        app.state::<MediaState>().keep_volume()
    })
    .await?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_library_lists_its_media_files_by_name_and_keeps_its_board() {
        let root = std::env::temp_dir().join(format!("media-library-{}", std::process::id()));
        let media = root.join(MEDIA_PREFIX);
        std::fs::create_dir_all(media.join("folder.mp3")).unwrap();
        for name in ["b.mp3", "A.png", "c.MP4", "notes.txt", "d.wav.part"] {
            std::fs::write(media.join(name), b"x").unwrap();
        }
        let state = MediaState::open(root.clone());
        let library = state.library.lock().unwrap();
        assert_eq!(library.files, ["media/A.png", "media/b.mp3", "media/c.MP4"]);
        let view = state.view(&library);
        assert_eq!(view.files[2], LibraryFile { reference: "media/c.MP4".into(), kind: MediaKind::Video });
        assert!(view.root.ends_with(std::path::MAIN_SEPARATOR));
        // A new board fills itself.
        assert_eq!(library.board.pad(1).unwrap().source, Some(quiz_core::PadSource::File { reference: "media/b.mp3".into() }));
        drop(library);

        assert_eq!(library_volume(&root), MAX_PLAYER_VOLUME);

        let board = SoundBoard { click: quiz_core::PadClick::Pause, ..SoundBoard::default() };
        AppFile::load::<SoundBoard>(root.join(BOARD_FILE)).0.store(&board).unwrap();
        assert_eq!(MediaState::open(root.clone()).library.lock().unwrap().board.click, quiz_core::PadClick::Pause);
        // The volume is kept, and one past full (a file edited by hand) plays at full.
        for (kept, read) in [(40, 40), (250, MAX_PLAYER_VOLUME)] {
            std::fs::write(root.join(PLAYER_FILE), format!(r#"{{"volume": {kept}}}"#)).unwrap();
            assert_eq!(library_volume(&root), read);
        }
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn the_steps_of_one_drag_are_kept_by_its_first_step_with_the_last_volume() {
        let root = std::env::temp_dir().join(format!("media-volume-{}", std::process::id()));
        let state = MediaState::open(root.clone());
        let set = |volume| state.set_volume(volume, |_| ());
        assert!(set(40));
        assert!(!set(30));
        assert!(!set(250));
        state.keep_volume().unwrap();
        assert_eq!(library_volume(&root), MAX_PLAYER_VOLUME);
        // Kept, the next change keeps itself again.
        assert!(set(20));
        state.keep_volume().unwrap();
        assert_eq!(library_volume(&root), 20);
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn the_board_is_kept_as_it_is_when_written() {
        let root = std::env::temp_dir().join(format!("media-board-{}", std::process::id()));
        let state = MediaState::open(root.clone());
        state.library.lock().unwrap().board.click = quiz_core::PadClick::Pause;
        state.keep_board().unwrap();
        assert_eq!(MediaState::open(root.clone()).library.lock().unwrap().board.click, quiz_core::PadClick::Pause);
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn the_levels_of_voice_effects_and_music_are_kept_with_the_volume() {
        let root = std::env::temp_dir().join(format!("media-levels-{}", std::process::id()));
        let state = MediaState::open(root.clone());
        assert_eq!(state.library.lock().unwrap().settings.levels, SoundLevels::default(), "all full at first");
        let mut told = None;
        assert!(state.set_level(SoundChannel::Voice, 60, |levels| told = Some(levels)));
        assert_eq!(told, Some(SoundLevels { voice: 60, ..SoundLevels::default() }));
        assert!(!state.set_level(SoundChannel::Music, 250, |_| ()), "kept with the change before");
        state.set_volume(70, |_| ());
        state.keep_volume().unwrap();
        let kept = MediaState::open(root.clone()).library.lock().unwrap().settings;
        assert_eq!(kept, PlayerSettings { volume: 70, levels: SoundLevels { voice: 60, effects: MAX_PLAYER_VOLUME, music: MAX_PLAYER_VOLUME } });
        // A file from before the levels plays them full; one past full plays at full.
        std::fs::write(root.join(PLAYER_FILE), r#"{"volume": 40, "levels": {"effects": 255}}"#).unwrap();
        assert_eq!(MediaState::open(root.clone()).library.lock().unwrap().settings.levels, SoundLevels::default());
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_level_written_wrong_loses_neither_the_others_nor_the_volume() {
        let root = std::env::temp_dir().join(format!("media-levels-lenient-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join(PLAYER_FILE), r#"{"volume": 40, "levels": {"voice": -5, "effects": 400, "music": 33.6}}"#).unwrap();
        let read = MediaState::open(root.clone()).library.lock().unwrap().settings;
        assert_eq!(read, PlayerSettings { volume: 40, levels: SoundLevels { voice: 0, effects: MAX_PLAYER_VOLUME, music: 34 } });
        std::fs::write(root.join(PLAYER_FILE), r#"{"volume": 40, "levels": {"voice": null, "effects": "loud", "music": 20}}"#).unwrap();
        let read = MediaState::open(root.clone()).library.lock().unwrap().settings;
        assert_eq!(read, PlayerSettings { volume: 40, levels: SoundLevels { voice: MAX_PLAYER_VOLUME, effects: MAX_PLAYER_VOLUME, music: 20 } });
        std::fs::write(root.join(PLAYER_FILE), r#"{"volume": 40, "levels": null}"#).unwrap();
        assert_eq!(library_volume(&root), 40, "levels that are no object leave the volume");
        std::fs::write(root.join(PLAYER_FILE), r#"{"volume": 40, "levels": [1, 2, 3]}"#).unwrap();
        let read = MediaState::open(root.clone()).library.lock().unwrap().settings;
        assert_eq!(read, PlayerSettings { volume: 40, levels: SoundLevels::default() }, "a list is not read by position");
        std::fs::remove_dir_all(&root).unwrap();
    }

    fn library_volume(root: &Path) -> u8 {
        MediaState::open(root.to_path_buf()).library.lock().unwrap().settings.volume
    }
}
