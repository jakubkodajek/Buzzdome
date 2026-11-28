//! Designs (themes) an AI assistant makes for the quizmaster (spec 5.2):
//! `save_theme` turns the assistant's request into a theme package installed
//! in the app's themes folder, where Studio's Design gallery finds it. A new
//! design starts from one of the app's own themes and keeps what it does not
//! change (TH-2); a design made before is changed in place by its id. The
//! assistant never deletes a design: the quizmaster does that in the app.

use crate::roots::Roots;
use quiz_core::theme::{BuzzerColorKey, ColorKey, FontKey, ScreenKey};
use quiz_core::theme::LocalizedText;
use quiz_core::style::is_hex_color;
use quiz_core::{custom_theme_id, HeadingCase, ThemeManifest, ThemeSource, BUILTIN_PREFIX, DEFAULT_THEME_ID, FONT_EXTENSIONS};
use quiz_file::theme_package::{self, Outcome};
use quiz_file::MediaSource;
use serde::Serialize;
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// The value that takes a key from the parent theme again (TH-2).
const INHERIT: &str = "default";
/// Longest background an assistant draws as SVG text, in bytes.
pub const MAX_SVG_BYTES: usize = 1 << 20;

/// The design `save_theme` saved.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    pub id: String,
    pub name: LocalizedText,
    pub version: String,
    /// It replaced a design made before.
    pub updated: bool,
}

/// The JSON Schema of `save_theme`'s arguments.
pub fn input_schema() -> Value {
    let color = json!({ "type": "string", "description": "#rrggbb or #rrggbbaa, or \"default\" to take the parent theme's again." });
    let keys = |keys: &[&str], value: &Value| -> Value { Value::Object(keys.iter().map(|key| ((*key).to_string(), value.clone())).collect()) };
    let color_keys: Vec<&str> = ColorKey::ALL.iter().map(|key| key.name()).collect();
    let screens: Vec<&str> = ScreenKey::ALL.iter().map(|key| key.name()).collect();
    let fonts: Vec<&str> = FontKey::ALL.iter().map(|key| key.name()).collect();
    let buzzers: Vec<&str> = BuzzerColorKey::ALL.iter().map(|key| key.name()).collect();
    let background = json!({
        "description": "An absolute path of a picture (PNG, JPEG, WebP, GIF, SVG) or video (MP4, WebM) in the folders, best 1920 x 1080; \
                        or {\"svg\": \"<svg ...>\"}, a 16:9 SVG you draw (viewBox 0 0 1920 1080, no scripts or outside links); \
                        or \"default\" to take the parent theme's again.",
        "anyOf": [{ "type": "string" }, { "type": "object", "properties": { "svg": { "type": "string" } }, "required": ["svg"] }],
    });
    let font = json!({ "type": "string", "description": "An absolute path of a WOFF2, WOFF, TTF or OTF font file in the folders, licensed for embedding (such as the SIL Open Font License), or \"default\"." });
    json!({
        "type": "object",
        "properties": {
            "id": { "type": "string", "description": "The id of a design made before (list_themes), to change it. Leave it out for a new design." },
            "name": {
                "description": "The design's name as the quizmaster gave it: one text, or {\"cs\": ..., \"en\": ...}. Needed for a new design.",
                "anyOf": [{ "type": "string" }, { "type": "object", "properties": { "cs": { "type": "string" }, "en": { "type": "string" } }, "required": ["cs", "en"] }],
            },
            "parent": { "type": "string", "description": format!("One of the app's own themes (list_themes, ids starting with {BUILTIN_PREFIX}) to start from: what the design does not set comes from it, fonts too. {DEFAULT_THEME_ID} when left out.") },
            "colors": { "type": "object", "properties": keys(&color_keys, &color), "additionalProperties": false },
            "corners": { "type": "string", "enum": ["round", "square", INHERIT] },
            "headings": { "type": "string", "enum": ["asWritten", "uppercase", INHERIT], "description": "How titles, team names and big numbers are written." },
            "fonts": { "type": "object", "properties": keys(&fonts, &font), "additionalProperties": false },
            "backgrounds": { "type": "object", "properties": keys(&screens, &background), "additionalProperties": false },
            "buzzerColors": { "type": "object", "properties": keys(&buzzers, &color), "additionalProperties": false, "description": "Light colours of RGB buzzers." },
            "author": { "type": "string" },
        },
    })
}

/// A file of the new package: where it is in the package, and where its
/// contents come from.
enum NewFile {
    Copied(PathBuf),
    Drawn(String),
}

/// Saves the design `request` describes (`input_schema`) into `folder`, the
/// app's themes folder. Files it names are read only inside `roots`.
/// `builtin` are the app's own themes, which a design starts from; `tag`
/// tells a new design's id apart from others of its name (`custom_theme_id`).
/// What is wrong with the request comes back worded for the assistant.
pub fn save_theme(request: &Value, roots: &Roots, builtin: &[ThemeSource], folder: &Path, tag: u32) -> Result<Saved, String> {
    let request = request.as_object().ok_or("give the design as an object")?;
    let installed = theme_package::installed_themes(builtin, folder).map_err(|e| e.to_string())?;
    let (mut manifest, old_package) = match request.get("id") {
        Some(id) => {
            let id = id.as_str().ok_or("id is not a text")?;
            if id.starts_with(BUILTIN_PREFIX) {
                return Err(format!("{id} is one of the app's own themes, which stay as they are: leave out id to make a new design with it as the parent"));
            }
            let package = theme_package::installed(folder, id).ok_or_else(|| format!("no design {id} was made on this computer (list_themes lists them)"))?;
            let read = theme_package::read_package(&package).map_err(|e| format!("the design {id} cannot be read: {e}"))?;
            (read.source.manifest, Some(package))
        }
        None => {
            let name = name(request.get("name").ok_or("name is missing: a new design needs the quizmaster's name for it")?)?;
            if let Some(same) = installed.themes.iter().find(|theme| !theme.id.starts_with(BUILTIN_PREFIX) && (theme.name.cs == name.cs || theme.name.en == name.en)) {
                return Err(format!("there is a design named {} already (id {}): give its id to change it, or another name", same.name.en, same.id));
            }
            let manifest = ThemeManifest {
                id: custom_theme_id(&name.en, tag),
                version: [1, 0, 0],
                name,
                author: None,
                parent: Some(DEFAULT_THEME_ID.into()),
                colors: BTreeMap::new(),
                fonts: BTreeMap::new(),
                corners: None,
                headings: None,
                backgrounds: BTreeMap::new(),
                buzzer_colors: BTreeMap::new(),
            };
            (manifest, None)
        }
    };
    if old_package.is_some() {
        manifest.version[2] += 1;
        if let Some(given) = request.get("name") {
            manifest.name = name(given)?;
        }
    }
    let version = manifest.version.map(|part| part.to_string()).join(".");
    let unknown: Vec<&String> = request.keys().filter(|key| !SAVE_KEYS.contains(&key.as_str())).collect();
    if !unknown.is_empty() {
        return Err(format!("unknown fields {unknown:?}: a design has {SAVE_KEYS:?}"));
    }
    if let Some(parent) = request.get("parent") {
        let parent = parent.as_str().ok_or("parent is not a text")?;
        if !builtin.iter().any(|theme| theme.manifest.id == parent) {
            return Err(format!("parent {parent} is not one of the app's own themes (list_themes, ids starting with {BUILTIN_PREFIX})"));
        }
        manifest.parent = Some(parent.into());
    }
    if let Some(author) = request.get("author") {
        manifest.author = Some(author.as_str().ok_or("author is not a text")?.to_string());
    }
    set_values(&mut manifest.colors, request.get("colors"), "colors", ColorKey::ALL, ColorKey::name, color)?;
    set_values(&mut manifest.buzzer_colors, request.get("buzzerColors"), "buzzerColors", BuzzerColorKey::ALL, BuzzerColorKey::name, color)?;
    manifest.corners = choice(request.get("corners"), "corners", manifest.corners)?;
    manifest.headings = choice::<HeadingCase>(request.get("headings"), "headings", manifest.headings)?;

    // Files: those kept from the design before, then the new ones, named by
    // the version so that a window showing the old file shows the new one.
    let mut files: Vec<(String, NewFile)> = Vec::new();
    let keep = |path: &String| old_package.as_ref().map(|package| (path.clone(), NewFile::Copied(package.join(path))));
    let mut new_files = |kind: &str, key: &str, file: NewFile, extension: &str| {
        let path = format!("{kind}/{key}-{version}.{extension}");
        files.push((path.clone(), file));
        path
    };
    let mut fonts = BTreeMap::new();
    let mut backgrounds = BTreeMap::new();
    for (key, given) in entries(request.get("fonts"), "fonts", FontKey::ALL, FontKey::name)? {
        let value = match given {
            Value::String(text) if text == INHERIT => None,
            Value::String(path) => {
                let path = roots.resolve(Path::new(path))?;
                let extension = font_extension(&path)?;
                Some(new_files("fonts", key.name(), NewFile::Copied(path), &extension))
            }
            _ => return Err(format!("fonts.{} is not a path", key.name())),
        };
        fonts.insert(key, value);
    }
    for (key, given) in entries(request.get("backgrounds"), "backgrounds", ScreenKey::ALL, ScreenKey::name)? {
        let value = match given {
            Value::String(text) if text == INHERIT => None,
            Value::String(path) => {
                let path = roots.resolve(Path::new(path))?;
                let extension = background_extension(&path)?;
                Some(new_files("backgrounds", key.name(), NewFile::Copied(path), &extension))
            }
            Value::Object(drawn) => {
                let svg = drawn.get("svg").and_then(Value::as_str).ok_or_else(|| format!("backgrounds.{} has no svg text", key.name()))?;
                check_svg(svg).map_err(|why| format!("backgrounds.{}: {why}", key.name()))?;
                Some(new_files("backgrounds", key.name(), NewFile::Drawn(svg.to_string()), "svg"))
            }
            _ => return Err(format!("backgrounds.{} is neither a path nor {{\"svg\": ...}}", key.name())),
        };
        backgrounds.insert(key, value);
    }
    apply(&mut manifest.fonts, fonts);
    apply(&mut manifest.backgrounds, backgrounds);
    let named: Vec<String> = manifest.files().into_iter().map(str::to_owned).collect();
    let mut kept: Vec<(String, NewFile)> = named.iter().filter(|path| !files.iter().any(|(new, _)| new == *path)).filter_map(keep).collect();
    kept.append(&mut files);
    let sources: Vec<(&str, MediaSource)> = kept
        .iter()
        .map(|(path, file)| {
            let source = match file {
                NewFile::Copied(from) => MediaSource::File(from),
                NewFile::Drawn(svg) => MediaSource::Bytes { name: path, bytes: svg.as_bytes() },
            };
            (path.as_str(), source)
        })
        .collect();
    // A file the assistant names checks out as the kind it is named.
    for (path, file) in &kept {
        if let NewFile::Copied(from) = file {
            check_contents(from, path)?;
        }
    }
    let outcome = theme_package::save_package(folder, &manifest, &sources).map_err(|e| e.to_string())?;
    Ok(Saved { id: manifest.id, name: manifest.name, version, updated: outcome == Outcome::Updated })
}

/// The fields of `save_theme`'s request.
const SAVE_KEYS: [&str; 10] = ["id", "name", "parent", "colors", "corners", "headings", "fonts", "backgrounds", "buzzerColors", "author"];

/// A name as one text for both languages, or one text each.
fn name(value: &Value) -> Result<LocalizedText, String> {
    let label = |text: Option<&str>| -> Result<String, String> {
        let text = text.map(str::trim).filter(|text| !text.is_empty()).ok_or("name is empty")?;
        if text.chars().count() > 100 {
            return Err("name is longer than 100 letters".into());
        }
        Ok(text.to_string())
    };
    match value {
        Value::String(text) => Ok(LocalizedText { cs: label(Some(text))?, en: label(Some(text))? }),
        Value::Object(names) => Ok(LocalizedText { cs: label(names.get("cs").and_then(Value::as_str))?, en: label(names.get("en").and_then(Value::as_str))? }),
        _ => Err("name is neither a text nor {\"cs\": ..., \"en\": ...}".into()),
    }
}

/// The keys of the section `section` the request gives, with their values.
fn entries<'a, K: Copy>(given: Option<&'a Value>, section: &str, all: &[K], name: fn(K) -> &'static str) -> Result<Vec<(K, &'a Value)>, String> {
    let Some(given) = given else { return Ok(Vec::new()) };
    let given: &Map<String, Value> = given.as_object().ok_or_else(|| format!("{section} is not an object"))?;
    given
        .iter()
        .map(|(key, value)| {
            let known = all.iter().copied().find(|k| name(*k) == key).ok_or_else(|| {
                format!("{section} has no {key}: it has {:?}", all.iter().map(|k| name(*k)).collect::<Vec<_>>())
            })?;
            Ok((known, value))
        })
        .collect()
}

/// Sets the values the request gives in a section; `"default"` takes the parent's again.
fn set_values<K: Copy + Ord>(
    values: &mut BTreeMap<K, String>,
    given: Option<&Value>,
    section: &str,
    all: &[K],
    name: fn(K) -> &'static str,
    valid: fn(&str) -> bool,
) -> Result<(), String> {
    for (key, value) in entries(given, section, all, name)? {
        let value = value.as_str().ok_or_else(|| format!("{section}.{} is not a text", name(key)))?;
        if value == INHERIT {
            values.remove(&key);
        } else if valid(value) {
            values.insert(key, value.to_string());
        } else {
            return Err(format!("{section}.{} = {value:?} is not #rrggbb or #rrggbbaa", name(key)));
        }
    }
    Ok(())
}

fn color(value: &str) -> bool {
    is_hex_color(value)
}

fn apply<K: Ord>(values: &mut BTreeMap<K, String>, changes: BTreeMap<K, Option<String>>) {
    for (key, value) in changes {
        match value {
            Some(value) => values.insert(key, value),
            None => values.remove(&key),
        };
    }
}

/// `corners` or `headings` as the request sets it: unchanged when it does not.
fn choice<T: serde::de::DeserializeOwned>(given: Option<&Value>, field: &str, current: Option<T>) -> Result<Option<T>, String> {
    match given {
        None => Ok(current),
        Some(Value::String(text)) if text == INHERIT => Ok(None),
        Some(value) => serde_json::from_value(value.clone()).map(Some).map_err(|_| format!("{field} = {value} is not one of its values")),
    }
}

/// The extension a font file `path` keeps in the package.
fn font_extension(path: &Path) -> Result<String, String> {
    let extension = extension(path);
    if FONT_EXTENSIONS.contains(&extension.as_str()) {
        Ok(extension)
    } else {
        Err(format!("{} is not a WOFF2, WOFF, TTF or OTF font", path.display()))
    }
}

/// The extension a background file `path` keeps in the package.
fn background_extension(path: &Path) -> Result<String, String> {
    let extension = extension(path);
    match quiz_core::MediaKind::of(&format!("x.{extension}")) {
        Some(quiz_core::MediaKind::Image | quiz_core::MediaKind::Video) => Ok(extension),
        _ => Err(format!("{} is not a picture or video Buzzdome shows", path.display())),
    }
}

fn extension(path: &Path) -> String {
    path.extension().map(|extension| extension.to_string_lossy().to_ascii_lowercase()).unwrap_or_default()
}

/// Checks that the file `from`, kept as `path` in the package, starts as
/// files of its kind do, so a file named `.png` that is no picture is not
/// shown on the projector.
fn check_contents(from: &Path, path: &str) -> Result<(), String> {
    use std::io::Read;
    let mut start = Vec::new();
    std::fs::File::open(from).and_then(|file| file.take(512).read_to_end(&mut start)).map_err(|e| format!("{} cannot be read: {e}", from.display()))?;
    let extension = path.rsplit_once('.').map_or("", |(_, extension)| extension);
    let fits = match extension {
        "png" | "jpg" | "jpeg" | "gif" | "webp" => crate::workbench::picture_type(&start).is_some(),
        "svg" => String::from_utf8_lossy(&start).contains("<svg") || std::fs::read_to_string(from).is_ok_and(|text| text.contains("<svg")),
        "woff2" => start.starts_with(b"wOF2"),
        "woff" => start.starts_with(b"wOFF"),
        "ttf" | "otf" => start.starts_with(&[0, 1, 0, 0]) || start.starts_with(b"OTTO") || start.starts_with(b"true"),
        // Videos are checked by the web view that plays them; a broken one shows the next background (BG-9).
        _ => true,
    };
    if fits {
        Ok(())
    } else {
        Err(format!("{} is not the {extension} file its name says", from.display()))
    }
}

/// Checks a background the assistant drew: an SVG picture of modest size.
/// It is shown as a picture, where a browser runs no script and loads no
/// outside file, so it needs no more than that.
fn check_svg(svg: &str) -> Result<(), String> {
    if svg.len() > MAX_SVG_BYTES {
        return Err(format!("the SVG is larger than {} KB", MAX_SVG_BYTES >> 10));
    }
    let start = svg.trim_start();
    if !(start.starts_with("<svg") || start.starts_with("<?xml")) || !svg.contains("</svg>") {
        return Err("it is not an SVG picture: write <svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 1920 1080\">...</svg>".into());
    }
    Ok(())
}
