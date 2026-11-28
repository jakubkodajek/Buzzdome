//! Designs (themes) an AI assistant makes for the quizmaster (spec 5.2):
//! `save_theme` turns the assistant's request into a theme package installed
//! in the app's themes folder, where Studio's Design gallery finds it. A new
//! design starts from one of the app's own themes and keeps what it does not
//! change (TH-2); a design made before is changed in place by its id. The
//! assistant never deletes a design: the quizmaster does that in the app.

use crate::roots::Roots;
use quiz_core::style::is_hex_color;
use quiz_core::theme::{BuzzerColorKey, ColorKey, FontKey, LocalizedText, ScreenKey};
use quiz_core::{custom_theme_id, HeadingCase, ThemeManifest, ThemeSource, BUILTIN_PREFIX, DEFAULT_THEME_ID, FONT_EXTENSIONS, MAX_LABEL_CHARS};
use quiz_file::theme_package::{self, Outcome, ThemePackageError};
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

/// Where a file of the new package comes from.
enum NewFile {
    Copied(PathBuf),
    Drawn(String),
}

/// A font or background the request gives: none takes the parent's again.
type Change = Option<(NewFile, String)>;

/// Saves the design `request` describes (`input_schema`) into `folder`, the
/// app's themes folder. Files it names are read only inside `roots`.
/// `builtin` are the app's own themes, which a design starts from; `tag`
/// tells a new design's id apart from others of its name (`custom_theme_id`).
/// What is wrong with the request comes back worded for the assistant.
pub fn save_theme(request: &Value, roots: &Roots, builtin: &[ThemeSource], folder: &Path, tag: u32) -> Result<Saved, String> {
    let request = request.as_object().ok_or("give the design as an object")?;
    let unknown: Vec<&String> = request.keys().filter(|key| !SAVE_KEYS.contains(&key.as_str())).collect();
    if !unknown.is_empty() {
        return Err(format!("unknown fields {unknown:?}: a design has {SAVE_KEYS:?}"));
    }
    let id = match request.get("id") {
        None | Some(Value::Null) => None,
        Some(Value::String(id)) => Some(id.as_str()),
        Some(_) => return Err("id is not a text".into()),
    };
    if let Some(id) = id.filter(|id| id.starts_with(BUILTIN_PREFIX)) {
        return Err(format!("{id} is one of the app's own themes, which stay as they are: leave out id to make a new design with it as the parent"));
    }
    let given_name = request.get("name").map(name).transpose()?;
    let parent = match request.get("parent") {
        None => None,
        Some(parent) => {
            let parent = parent.as_str().ok_or("parent is not a text")?;
            if !builtin.iter().any(|theme| theme.manifest.id == parent) {
                return Err(format!("parent {parent} is not one of the app's own themes (list_themes, ids starting with {BUILTIN_PREFIX})"));
            }
            Some(parent.to_string())
        }
    };
    let author = match request.get("author") {
        None => None,
        Some(author) => {
            let author = author.as_str().ok_or("author is not a text")?.trim();
            if author.chars().count() > MAX_LABEL_CHARS {
                return Err(format!("author is longer than {MAX_LABEL_CHARS} letters"));
            }
            Some((!author.is_empty()).then(|| author.to_string()))
        }
    };
    // The files the request names are checked before the themes folder is held.
    let fonts = changes(request.get("fonts"), "fonts", FontKey::ALL, FontKey::name, |key, given| match given {
        Value::String(path) => {
            let path = roots.resolve(Path::new(path))?;
            let extension = font_extension(&path)?;
            Ok((NewFile::Copied(path), extension))
        }
        _ => Err(format!("fonts.{} is not a path", key.name())),
    })?;
    let backgrounds = changes(request.get("backgrounds"), "backgrounds", ScreenKey::ALL, ScreenKey::name, |key, given| match given {
        Value::String(path) => {
            let path = roots.resolve(Path::new(path))?;
            let extension = background_extension(&path)?;
            Ok((NewFile::Copied(path), extension))
        }
        Value::Object(drawn) => {
            let svg = drawn.get("svg").and_then(Value::as_str).ok_or_else(|| format!("backgrounds.{} has no svg text", key.name()))?;
            check_svg(svg).map_err(|why| format!("backgrounds.{}: {why}", key.name()))?;
            Ok((NewFile::Drawn(svg.to_string()), "svg".into()))
        }
        _ => Err(format!("backgrounds.{} is neither a path nor {{\"svg\": ...}}", key.name())),
    })?;
    for (file, extension) in fonts.values().chain(backgrounds.values()).flatten() {
        if let NewFile::Copied(from) = file {
            check_copied(from, extension)?;
        }
    }

    let saved = theme_package::update(folder, |locked| {
        let (mut manifest, old) = match id {
            Some(id) => {
                let read = match locked.package(id) {
                    Ok(read) => read,
                    Err(ThemePackageError::NotInstalled(_)) => return Ok(Err(format!("no design {id} was made on this computer (list_themes lists them)"))),
                    Err(e) => return Ok(Err(format!("the design {id} cannot be read: {e}"))),
                };
                let mut manifest = read.source.manifest.clone();
                let Some(version) = manifest.next_version() else {
                    return Ok(Err(format!("the design {id} has the highest version there is and cannot be changed: make a new design")));
                };
                manifest.version = version;
                (manifest, Some(read))
            }
            None => {
                let Some(name) = given_name.clone() else { return Ok(Err("name is missing: a new design needs the quizmaster's name for it".into())) };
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
        if let Some(name) = &given_name {
            manifest.name = name.clone();
        }
        let themes = locked.themes(builtin).map_err(ThemePackageError::Theme)?;
        if let Some(same) = themes.themes.iter().find(|theme| theme.id != manifest.id && same_name(&theme.name, &manifest.name)) {
            let whose = if same.id.starts_with(BUILTIN_PREFIX) { "one of the app's own themes" } else { "a design" };
            return Ok(Err(format!("{} is the name of {whose} already (id {}): give another name, or that design's id to change it", same.name.en, same.id)));
        }
        if let Some(parent) = &parent {
            manifest.parent = Some(parent.clone());
        }
        if let Some(author) = &author {
            manifest.author = author.clone();
        }
        let set = [
            set_values(&mut manifest.colors, request.get("colors"), "colors", ColorKey::ALL, ColorKey::name),
            set_values(&mut manifest.buzzer_colors, request.get("buzzerColors"), "buzzerColors", BuzzerColorKey::ALL, BuzzerColorKey::name),
        ];
        if let Some(Err(why)) = set.into_iter().find(Result::is_err) {
            return Ok(Err(why));
        }
        match (choice(request.get("corners"), "corners", manifest.corners), choice::<HeadingCase>(request.get("headings"), "headings", manifest.headings)) {
            (Ok(corners), Ok(headings)) => (manifest.corners, manifest.headings) = (corners, headings),
            (Err(why), _) | (_, Err(why)) => return Ok(Err(why)),
        }
        Ok(Ok(write(locked, manifest, old, &fonts, &backgrounds)?))
    });
    saved.map_err(|e| e.to_string())?
}

/// Writes the design `manifest`, changed from the package `old` if any, with
/// the new `fonts` and `backgrounds`. New files are named by the version, so
/// a window showing the old file shows the new one; the old design's files
/// stay in the package too, for a projector that still shows them until it
/// reads the themes again, and go with the next change.
fn write(
    locked: &theme_package::Locked,
    mut manifest: ThemeManifest,
    old: Option<theme_package::Package>,
    fonts: &BTreeMap<FontKey, Change>,
    backgrounds: &BTreeMap<ScreenKey, Change>,
) -> Result<Saved, ThemePackageError> {
    let version = manifest.version.map(|part| part.to_string()).join(".");
    let mut files: Vec<(String, &NewFile)> = Vec::new();
    for (key, change) in fonts {
        match place(&mut files, &format!("fonts/{}-{version}", key.name()), change) {
            Some(path) => manifest.fonts.insert(*key, path),
            None => manifest.fonts.remove(key),
        };
    }
    for (key, change) in backgrounds {
        match place(&mut files, &format!("backgrounds/{}-{version}", key.name()), change) {
            Some(path) => manifest.backgrounds.insert(*key, path),
            None => manifest.backgrounds.remove(key),
        };
    }
    let json = old.as_ref().map_or_else(|| manifest.to_json(), |old| manifest.to_json_keeping(&old.json));
    let kept: Vec<(String, PathBuf)> = old
        .as_ref()
        .map(|old| old.source.manifest.files().into_iter().filter(|path| !files.iter().any(|(new, _)| new == path)).map(|path| (path.to_string(), old.folder.join(path))).collect())
        .unwrap_or_default();
    let mut sources: Vec<(&str, MediaSource)> = kept.iter().map(|(path, from)| (path.as_str(), MediaSource::File(from))).collect();
    sources.extend(files.iter().map(|(path, file)| {
        let source = match file {
            NewFile::Copied(from) => MediaSource::File(from),
            NewFile::Drawn(svg) => MediaSource::Bytes { name: path, bytes: svg.as_bytes() },
        };
        (path.as_str(), source)
    }));
    let outcome = locked.save(&json, &sources)?;
    Ok(Saved { id: manifest.id, name: manifest.name, version, updated: outcome == Outcome::Updated })
}

/// The path in the package of the file `change` gives, named `stem` and
/// its extension, added to `files`; none when it takes the parent's again.
/// One file given for two screens is kept once.
fn place<'a>(files: &mut Vec<(String, &'a NewFile)>, stem: &str, change: &'a Change) -> Option<String> {
    let (file, extension) = change.as_ref()?;
    if let NewFile::Copied(from) = file {
        if let Some((path, _)) = files.iter().find(|(_, other)| matches!(other, NewFile::Copied(other) if other == from)) {
            return Some(path.clone());
        }
    }
    let path = format!("{stem}.{extension}");
    files.push((path.clone(), file));
    Some(path)
}

/// Whether two names read the same in either language, whatever the case
/// and spaces: the quizmaster could not tell the designs apart in the gallery.
fn same_name(a: &LocalizedText, b: &LocalizedText) -> bool {
    let plain = |text: &str| text.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase();
    let (a, b) = ([plain(&a.cs), plain(&a.en)], [plain(&b.cs), plain(&b.en)]);
    a.iter().any(|name| b.contains(name))
}

/// The fonts or backgrounds the request gives in `section`, each read by
/// `read` or `"default"` (none) to take the parent's again.
fn changes<K: Copy + Ord>(
    given: Option<&Value>,
    section: &str,
    all: &[K],
    name: fn(K) -> &'static str,
    read: impl Fn(K, &Value) -> Result<(NewFile, String), String>,
) -> Result<BTreeMap<K, Change>, String> {
    entries(given, section, all, name)?
        .into_iter()
        .map(|(key, value)| match value {
            Value::String(text) if text == INHERIT => Ok((key, None)),
            value => Ok((key, Some(read(key, value)?))),
        })
        .collect()
}

/// The fields of `save_theme`'s request.
const SAVE_KEYS: [&str; 10] = ["id", "name", "parent", "colors", "corners", "headings", "fonts", "backgrounds", "buzzerColors", "author"];

/// A name as one text for both languages, or one text each.
fn name(value: &Value) -> Result<LocalizedText, String> {
    let label = |text: Option<&str>| -> Result<String, String> {
        let text = text.map(str::trim).filter(|text| !text.is_empty()).ok_or("name is empty")?;
        if text.chars().count() > MAX_LABEL_CHARS {
            return Err(format!("name is longer than {MAX_LABEL_CHARS} letters"));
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
) -> Result<(), String> {
    for (key, value) in entries(given, section, all, name)? {
        let value = value.as_str().ok_or_else(|| format!("{section}.{} is not a text", name(key)))?;
        if value == INHERIT {
            values.remove(&key);
        } else if is_hex_color(value) {
            values.insert(key, value.to_string());
        } else {
            return Err(format!("{section}.{} = {value:?} is not #rrggbb or #rrggbbaa", name(key)));
        }
    }
    Ok(())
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
    let extension = file_extension(path);
    if FONT_EXTENSIONS.contains(&extension.as_str()) {
        Ok(extension)
    } else {
        Err(format!("{} is not a WOFF2, WOFF, TTF or OTF font", path.display()))
    }
}

/// The extension a background file `path` keeps in the package.
fn background_extension(path: &Path) -> Result<String, String> {
    let extension = file_extension(path);
    match quiz_core::MediaKind::of(&format!("x.{extension}")) {
        Some(quiz_core::MediaKind::Image | quiz_core::MediaKind::Video) => Ok(extension),
        _ => Err(format!("{} is not a picture or video Buzzdome shows", path.display())),
    }
}

fn file_extension(path: &Path) -> String {
    quiz_core::extension(&path.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default())
}

/// Checks the file `from` the assistant names, kept with `extension` in
/// the package: not larger than files of its kind may be, and starting as
/// they do, so a file named `.png` that is no picture is not shown on the
/// projector.
fn check_copied(from: &Path, extension: &str) -> Result<(), String> {
    use std::io::Read;
    let limit = theme_package::size_limit(&format!("x.{extension}"));
    let size = std::fs::metadata(from).map_err(|e| format!("{} cannot be read: {e}", from.display()))?.len();
    if size > limit {
        return Err(format!("{} is larger than {} MB, the most a design's {extension} file may be", from.display(), limit >> 20));
    }
    let mut start = Vec::new();
    let head = if extension == "svg" { SVG_START_BYTES } else { 512 };
    std::fs::File::open(from).and_then(|file| file.take(head).read_to_end(&mut start)).map_err(|e| format!("{} cannot be read: {e}", from.display()))?;
    let fits = match extension {
        "png" | "jpg" | "jpeg" | "gif" | "webp" => crate::workbench::picture_type(&start).is_some(),
        "svg" => String::from_utf8_lossy(&start).contains("<svg"),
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

/// How far into an SVG file its `<svg` element is looked for: past a long
/// comment or doctype, never the whole file.
const SVG_START_BYTES: u64 = 64 << 10;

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
