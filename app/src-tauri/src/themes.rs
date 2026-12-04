//! The themes (spec 5.2): the built-in theme packages in
//! `app/src-tauri/themes/<id>/`, shipped with the app as resources, and the
//! designs made on this computer, installed in the app's local data, `themes/<id>/`
//! (TH-6) by an AI assistant (MCP `save_theme`) or by a quiz file that
//! carries one. The built-in `theme.json` files are also compiled in, so the
//! app always has its complete default theme; the packages' pictures and
//! fonts are served to the windows from their folders.

use crate::error::{AppError, CmdResult};
use crate::{app_log, off_ui, DiskWork};
use quiz_core::{Theme, ThemeError, ThemeManifest, ThemeSource};
use quiz_file::theme_package::{self, Outcome};
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

/// The folder of the theme packages in the app's resources (`bundle.resources`).
pub const RESOURCE_FOLDER: &str = "themes";

/// A built-in theme: its id, which is also its folder, and its `theme.json`.
macro_rules! builtin {
    ($id:literal) => {
        ($id, include_str!(concat!("../themes/", $id, "/theme.json")))
    };
}

/// The built-in themes in gallery order, the default first.
const BUILTIN: [(&str, &str); 12] = [
    builtin!("builtin.classic"),
    builtin!("builtin.studio"),
    builtin!("builtin.night"),
    builtin!("builtin.showtime"),
    builtin!("builtin.neon"),
    builtin!("builtin.daylight"),
    builtin!("builtin.aurora"),
    builtin!("builtin.sunset"),
    builtin!("builtin.chalkboard"),
    builtin!("builtin.gala"),
    builtin!("builtin.bakchus"),
    builtin!("builtin.bakchus-contours"),
];

/// The themes the windows can draw with: the built-in ones and the designs
/// in `folder`, read again when the Director asks (`list_themes`), since an
/// AI app may have saved one meanwhile.
pub struct Themes {
    builtin: Vec<ThemeSource>,
    folder: PathBuf,
    /// Where Windows keeps the files of packaged apps (MSIX), each with its
    /// own copy of the app's local data (`shadow_folders`); none elsewhere.
    packages: Option<Packages>,
    /// The designs in those copies refused for what they are, as they were
    /// then: not tried again until they change (`theme_package::adopt`).
    refused: Mutex<BTreeSet<(PathBuf, String)>>,
    current: Mutex<Vec<Theme>>,
    /// The designs left out at the last reading, logged only when they change.
    skipped: Mutex<Vec<String>>,
    /// Held while the themes are read again and the windows told, so they
    /// hear the themes in the order they were read.
    refreshing: Mutex<()>,
}

impl Themes {
    pub fn load(builtin: Vec<ThemeSource>, folder: PathBuf, packages: Option<Packages>) -> Themes {
        let themes = Themes { builtin, folder, packages, refused: Mutex::new(BTreeSet::new()), current: Mutex::new(Vec::new()), skipped: Mutex::new(Vec::new()), refreshing: Mutex::new(()) };
        themes.rescan();
        themes
    }

    /// The themes as last read, the default first.
    pub fn list(&self) -> Vec<Theme> {
        self.current.lock().unwrap().clone()
    }

    /// The folder of the designs made on this computer.
    pub fn folder(&self) -> &Path {
        &self.folder
    }

    /// Reads the themes again; true when they changed. A design that cannot
    /// be used goes in the log.
    fn rescan(&self) -> bool {
        let read = theme_package::installed_themes(&self.builtin, &self.folder);
        let themes = match read {
            Ok(installed) => {
                // Read again on every focus of a window: the log hears of each once.
                let mut skipped = self.skipped.lock().unwrap();
                if *skipped != installed.skipped {
                    for left_out in installed.skipped.iter().filter(|left_out| !skipped.contains(left_out)) {
                        app_log::note(&format!("design left out: {left_out}"));
                    }
                    *skipped = installed.skipped;
                }
                installed.themes
            }
            // The built-in themes were read at start, so this is not met.
            Err(e) => {
                app_log::note(&format!("themes not read: {e}"));
                return false;
            }
        };
        let mut current = self.current.lock().unwrap();
        let changed = *current != themes;
        *current = themes;
        changed
    }

    /// Takes in the designs an AI app installed as a packaged app (MSIX)
    /// saved into its own copy of the themes folder, when the Director asks
    /// for the themes (`list_themes`): never as the app starts, nor as a
    /// show begins, since a design can take a while to copy. During a show
    /// nothing is taken (`theme_package::update`), so they wait.
    fn adopt(&self) {
        let Some(packages) = &self.packages else { return };
        let mut refused = self.refused.lock().unwrap();
        for shadow in packages.shadow_folders() {
            for (id, outcome) in theme_package::adopt(&shadow, &self.folder, &mut refused) {
                match outcome {
                    Ok(outcome) => app_log::note(&format!("design {id} from {}: {outcome:?}", shadow.display())),
                    Err(e) => app_log::note(&format!("design {id} not taken from {}: {e}", shadow.display())),
                }
            }
        }
    }

    /// Reads the themes again and tells every window, when they changed
    /// (`themes`).
    pub(crate) fn refresh(&self, app: &AppHandle) {
        let _refreshing = self.refreshing.lock().unwrap();
        if self.rescan() {
            let _ = app.emit("themes", self.list());
        }
    }
}

/// Where Windows keeps packaged apps' files: `%LOCALAPPDATA%\Packages`. An
/// AI app installed as one (the packaged Claude Desktop) runs
/// the app's MCP server (`--mcp`) inside its package, and Windows puts the
/// new files the server writes to the app's local data in the package's
/// `LocalCache\Local` instead ("Understanding how packaged desktop apps run
/// on Windows", learn.microsoft.com).
pub struct Packages {
    folder: PathBuf,
    identifier: String,
}

impl Packages {
    /// On Windows, the packages under `local_data`, the user's local data
    /// folder, for the app `identifier`; elsewhere none.
    pub fn of(local_data: &Path, identifier: &str) -> Option<Packages> {
        cfg!(windows).then(|| Packages { folder: local_data.join("Packages"), identifier: identifier.to_string() })
    }

    /// The copies of the app's themes folder that are there, of the packaged
    /// AI apps the app connects (`assistants::packaged_apps`) only: no other
    /// app's package can bring a design in.
    fn shadow_folders(&self) -> Vec<PathBuf> {
        quiz_ai::assistants::packaged_apps(&self.folder)
            .into_iter()
            .map(|package| package.join("LocalCache").join("Local").join(&self.identifier).join(theme_package::THEMES_FOLDER))
            .filter(|shadow| shadow.is_dir())
            .collect()
    }
}

/// The built-in themes as read from their packages. `folder_of` gives a
/// theme's package folder from its id, ending with a path separator. What
/// a package has that the app does not know goes in the log, so a typo
/// that falls back to the parent's value is found.
pub fn builtin_sources(folder_of: impl Fn(&str) -> String) -> Result<Vec<ThemeSource>, ThemeError> {
    BUILTIN
        .iter()
        .map(|(id, json)| {
            let (manifest, ignored) = ThemeManifest::from_json(json)?;
            if !ignored.is_empty() {
                app_log::note(&format!("the theme {id} has what the app does not know: {}", ignored.iter().map(ToString::to_string).collect::<Vec<_>>().join(", ")));
            }
            Ok(ThemeSource { manifest, root: folder_of(id) })
        })
        .collect()
}

/// Installs the design the quiz in the theme `quiz_theme` unpacked into
/// `root` carries, unless one as new, or one made here, is installed (TH-1),
/// and tells the windows. A quiz brings only its own theme. A design that
/// cannot be installed goes in the log: the quiz then shows the default
/// theme, and the Design gallery says its theme is missing. Not during a
/// show: no show begins meanwhile (`DiskWork`).
pub fn take_carried(app: &AppHandle, root: &Path, quiz_theme: Option<&str>) {
    let Ok(_disk) = DiskWork::begin(app) else { return };
    let themes = app.state::<Themes>();
    match theme_package::install_carried(root, quiz_theme, themes.folder()) {
        Ok(None) => return,
        Ok(Some((_, Outcome::Kept))) => {}
        Ok(Some((id, outcome))) => app_log::note(&format!("design {id} from a quiz file: {outcome:?}")),
        Err(e) => app_log::note(&format!("the design a quiz file carries was not installed: {e}")),
    }
    // Also when it stays: installing may have put back a design set aside (`theme_package::install`).
    themes.refresh(app);
}

/// The package a quiz file of the quiz in the theme `id`, whose draft is in
/// `root`, carries: the design as made on this computer, else as the quiz
/// file it was opened from brought it.
pub fn package_for(app: &AppHandle, id: Option<&str>, root: &Path) -> Option<PathBuf> {
    theme_package::package_for(id, Some(app.state::<Themes>().folder()), root)
}

/// Every theme, the default first (`DEFAULT_THEME_ID`), read again: a
/// design an AI app saved since shows. When they changed, every window is
/// told (`themes`). During a show they are not read again, so the
/// projector's look changes only as the show does.
#[tauri::command]
pub async fn list_themes(app: AppHandle) -> CmdResult<Vec<Theme>> {
    off_ui(move || {
        let themes = app.state::<Themes>();
        if crate::refuse_during_show(&app).is_ok() {
            // No show begins while a design is copied in (`DiskWork`).
            if let Ok(_disk) = DiskWork::begin(&app) {
                themes.adopt();
            }
            themes.refresh(&app);
        }
        Ok(themes.list())
    })
    .await
}

/// Deletes the design `id` made on this computer; the app's own themes stay.
/// A quiz in it then shows the default theme until it is opened from a quiz
/// file that carries it. Refused during a show (`DiskWork`).
#[tauri::command]
pub async fn delete_theme(app: AppHandle, id: String) -> CmdResult<()> {
    off_ui(move || {
        let _disk = DiskWork::begin(&app)?;
        let themes = app.state::<Themes>();
        theme_package::remove(themes.folder(), &id).map_err(|e| match e {
            theme_package::ThemePackageError::File(e) => AppError::from(e),
            _ => AppError::NoSuchTheme { id: id.clone() },
        })?;
        themes.refresh(&app);
        Ok(())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use quiz_core::{ThemeFile, BUILTIN_PREFIX, DEFAULT_THEME_ID};
    use std::path::Path;

    const PACKAGES: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/themes");

    /// The built-in themes with every value filled in.
    fn builtin_themes(folder_of: impl Fn(&str) -> String) -> Result<Vec<Theme>, ThemeError> {
        quiz_core::resolve_themes(&builtin_sources(folder_of)?, &[]).map(|resolved| resolved.themes)
    }

    fn on_disk(id: &str) -> String {
        format!("{PACKAGES}/{id}/")
    }

    #[test]
    fn a_theme_saved_meanwhile_shows_once_the_themes_are_read_again() {
        let folder = std::env::temp_dir().join(format!("buzzdome-themes-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&folder);
        let themes = Themes::load(builtin_sources(on_disk).unwrap(), folder.clone(), None);
        assert_eq!(themes.list().len(), BUILTIN.len());
        assert!(!themes.rescan(), "nothing changed");
        let json = r##"{ "format": 1, "id": "custom.sea-1", "version": "1.0.0", "name": { "cs": "Moře", "en": "Sea" }, "colors": { "accent": "#0088ff" } }"##;
        theme_package::update(&folder, |locked| locked.save(theme_package::Staged::new(&folder)?, json, None, false)).unwrap();
        assert!(themes.rescan());
        assert_eq!(themes.list().last().unwrap().id, "custom.sea-1");
        let draft = folder.join("no-draft");
        assert_eq!(theme_package::package_for(Some("custom.sea-1"), Some(themes.folder()), &draft), Some(folder.join("custom.sea-1")));
        assert_eq!(theme_package::package_for(Some(DEFAULT_THEME_ID), Some(themes.folder()), &draft), None, "the app's own themes are never carried");
        theme_package::remove(&folder, "custom.sea-1").unwrap();
        assert!(themes.rescan());
        assert_eq!(themes.list().len(), BUILTIN.len());
    }

    #[test]
    fn a_designs_folder_that_is_a_file_leaves_the_built_in_themes() {
        let base = std::env::temp_dir().join(format!("buzzdome-themes-file-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&base).unwrap();
        let file = base.join(theme_package::THEMES_FOLDER);
        std::fs::write(&file, "not a folder").unwrap();
        let themes = Themes::load(builtin_sources(on_disk).unwrap(), file.clone(), None);
        assert_eq!(themes.list(), builtin_themes(on_disk).unwrap());
        assert!(!themes.rescan());
        assert_eq!(theme_package::package_for(Some("custom.sea-1"), Some(themes.folder()), &base.join("no-draft")), None);
        // Nor when it is not there at all.
        let missing = base.join("missing");
        assert_eq!(Themes::load(builtin_sources(on_disk).unwrap(), missing, None).list(), builtin_themes(on_disk).unwrap());
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_design_a_packaged_ai_app_saved_in_its_own_copy_is_taken_in() {
        let base = std::env::temp_dir().join(format!("buzzdome-packages-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let folder = base.join("app").join(theme_package::THEMES_FOLDER);
        let packages = Packages { folder: base.join("Packages"), identifier: "cz.example.app".to_string() };
        let shadow = packages.folder.join("Claude_pzs8sxrjxfjjc").join("LocalCache").join("Local").join("cz.example.app").join(theme_package::THEMES_FOLDER);
        let json = r##"{ "format": 1, "id": "custom.sea-1", "version": "1.0.0", "name": { "cs": "Moře", "en": "Sea" } }"##;
        theme_package::update(&shadow, |locked| locked.save(theme_package::Staged::new(&shadow)?, json, None, true)).unwrap();

        let other = packages.folder.join("Other_xyz").join("LocalCache").join("Local").join("cz.example.app").join(theme_package::THEMES_FOLDER);
        let json_other = json.replace("custom.sea-1", "custom.other-1");
        theme_package::update(&other, |locked| locked.save(theme_package::Staged::new(&other)?, &json_other, None, true)).unwrap();
        assert_eq!(packages.shadow_folders(), vec![shadow.clone()], "only the AI apps' packages");

        let themes = Themes::load(builtin_sources(on_disk).unwrap(), folder.clone(), Some(packages));
        assert_eq!(themes.list().len(), BUILTIN.len(), "nothing is taken as the app starts");
        themes.adopt();
        assert!(themes.rescan());
        assert_eq!(themes.list().last().unwrap().id, "custom.sea-1");
        assert!(theme_package::installed(&folder, "custom.sea-1").is_some_and(|package| package.join(".made-here").is_file()));
        assert!(!shadow.join("custom.sea-1").exists(), "taken out of the copy");
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn built_in_themes_are_valid_packages_in_their_own_folders() {
        for (id, json) in BUILTIN {
            let (manifest, ignored) = ThemeManifest::from_json(json).unwrap();
            assert_eq!(manifest.id, id);
            assert!(id.starts_with(BUILTIN_PREFIX), "{id}");
            assert!(ignored.is_empty(), "{id}: {ignored:?}");
        }
        let themes = builtin_themes(on_disk).unwrap();
        assert_eq!(themes[0].id, DEFAULT_THEME_ID);
        assert_eq!(themes.len(), BUILTIN.len());
    }

    #[test]
    fn every_file_a_built_in_theme_uses_is_there_with_its_font_licence() {
        for theme in builtin_themes(on_disk).unwrap() {
            let b = &theme.backgrounds;
            let backgrounds = [&b.default, &b.welcome, &b.question, &b.answer, &b.leaderboard, &b.round_end, &b.r#final];
            let fonts = [&theme.fonts.heading, &theme.fonts.body];
            for ThemeFile { root, path } in backgrounds.into_iter().chain(fonts) {
                assert!(Path::new(root).join(path).is_file(), "{}: {root}{path}", theme.id);
            }
            // Fonts are under the SIL Open Font License, which goes with them. They are
            // cut to Latin, a Modified Version, which may not keep a Reserved Font Name.
            for ThemeFile { root, path } in fonts {
                let licence = Path::new(root).join(path).with_file_name("OFL.txt");
                let text = std::fs::read_to_string(&licence).unwrap_or_else(|e| panic!("{}: {}: {e}", theme.id, licence.display()));
                assert!(!text.contains("with Reserved Font Name"), "{}: {}", theme.id, licence.display());
            }
        }
    }

    /// The quiz format guide, which AI assistants read too, names every
    /// built-in theme, in gallery order.
    #[test]
    fn the_quiz_format_guide_lists_the_built_in_themes() {
        let ids: Vec<String> = BUILTIN.iter().map(|(id, _)| format!("`{id}`")).collect();
        assert!(quiz_ai::FORMAT_GUIDE.contains(&format!("({}, later installed themes", ids.join(", "))), "docs/quiz-format.md: the theme row");
    }

    /// The browser preview and the UI tests use the built-in themes as
    /// `list_themes` returns them, with the files served by Vite. Written as
    /// TypeScript typed as `Theme`, so the compiler checks the named values
    /// (`corners`, `headings`) that JSON would type as any string.
    #[test]
    fn export_built_in_themes_for_the_preview() {
        let Ok(dir) = std::env::var("TS_RS_EXPORT_DIR") else { return };
        let themes = builtin_themes(|id| format!("/src-tauri/{RESOURCE_FOLDER}/{id}/")).unwrap();
        let ts = format!(
            "// Generated by `cargo test` from the built-in theme packages in src-tauri/{RESOURCE_FOLDER}. Do not edit this file manually.\n\n\
             import type {{ Theme }} from \"./Theme\";\n\n\
             export const BUILTIN_THEMES: readonly Theme[] = {};\n",
            serde_json::to_string_pretty(&themes).unwrap(),
        );
        std::fs::write(Path::new(&dir).join("BuiltinThemes.ts"), ts).unwrap();
    }
}
