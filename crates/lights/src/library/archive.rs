//! A whole Open Fixture Library made into our library: a checkout's
//! `fixtures` folder (`examples/ofl-import.rs`), or the zip of every
//! fixture its website gives (<https://open-fixture-library.org/download.ofl>,
//! made by its "ofl" export plugin, `plugins/ofl/export.js` there: each
//! definition as `<manufacturer>/<model>.json`, and `manufacturers.json`),
//! which the app downloads to bring its library up to date (spec LT-9).

use super::ofl::{self, Converted};
use super::{Library, LibraryFixture, LibrarySource};
use serde_json::Value;
use std::io::{Cursor, Read};

/// The major version of the Open Fixture Library's format that `ofl`
/// follows (its `schemas/fixture.json` was 12.6.0 at the built-in
/// library's commit). A download in another is refused: its format may
/// have changed in ways the conversion does not know.
pub const SCHEMA_MAJOR: &str = "12";
/// Most bytes one definition in a zip may unpack to.
const MAX_DEFINITION_BYTES: u64 = 4 << 20;
/// Most bytes a whole zip may unpack to.
const MAX_ARCHIVE_BYTES: u64 = 256 << 20;

/// What became of the definitions besides the models taken.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct ImportCounts {
    pub redirects: usize,
    pub lasers: usize,
    pub without_modes: usize,
    /// Definitions that are not JSON, not text or too long.
    pub unreadable: usize,
}

/// Definitions converted one by one into a library.
pub struct Import {
    manufacturers: Value,
    fixtures: Vec<LibraryFixture>,
    pub counts: ImportCounts,
}

impl Import {
    /// An import with the manufacturers' names from `manufacturers`
    /// (`manufacturers.json`).
    pub fn new(manufacturers: &str) -> serde_json::Result<Import> {
        Ok(Import { manufacturers: serde_json::from_str(manufacturers)?, fixtures: Vec::new(), counts: ImportCounts::default() })
    }

    /// Adds `text`, the definition of model `model` by manufacturer `maker`
    /// (their keys).
    pub fn add(&mut self, maker: &str, model: &str, text: &str) {
        let name = self.manufacturers.get(maker).and_then(|m| m.get("name")).and_then(Value::as_str).unwrap_or(maker).to_owned();
        match ofl::convert(&name, &format!("{maker}/{model}"), text) {
            Ok(Converted::Fixture(fixture)) => self.fixtures.push(fixture),
            Ok(Converted::Redirect) => self.counts.redirects += 1,
            Ok(Converted::Laser) => self.counts.lasers += 1,
            Ok(Converted::NoModes) => self.counts.without_modes += 1,
            Err(_) => self.unreadable(),
        }
    }

    /// Counts a definition that could not be read: not JSON, not text, or
    /// too long.
    pub fn unreadable(&mut self) {
        self.counts.unreadable += 1;
    }

    /// The library, sorted by manufacturer and model.
    pub fn finish(mut self, source: LibrarySource) -> Library {
        self.fixtures.sort_by_cached_key(|f| (f.manufacturer.to_lowercase(), f.name.to_lowercase(), f.key.clone()));
        Library { source, fixtures: self.fixtures }
    }
}

/// Why a zip of the Open Fixture Library was not made into a library.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum ArchiveError {
    #[error("not a zip of fixture definitions: {0}")]
    NotRead(String),
    /// A definition says it is in another major version of the format.
    #[error("the fixture definitions are in format {version}")]
    FormatChanged { version: String },
}

/// How much a zip may unpack to.
#[derive(Debug, Clone, Copy)]
struct Limits {
    /// Most bytes of one definition; a longer one is counted unreadable.
    definition: u64,
    /// Most bytes of `manufacturers.json` and the definitions together.
    archive: u64,
}

/// The library in `zip` (bytes of the Open Fixture Library's download),
/// credited to `source`.
pub fn from_zip(zip: &[u8], source: LibrarySource) -> Result<(Library, ImportCounts), ArchiveError> {
    from_zip_within(zip, source, Limits { definition: MAX_DEFINITION_BYTES, archive: MAX_ARCHIVE_BYTES })
}

/// `from_zip` within `limits`. Only `manufacturers.json` and the entries
/// named as definitions (`definition_of`) are unpacked; other files, such
/// as pictures or notes, are passed over unread.
fn from_zip_within(zip: &[u8], source: LibrarySource, limits: Limits) -> Result<(Library, ImportCounts), ArchiveError> {
    let not_read = |e: &dyn std::fmt::Display| ArchiveError::NotRead(e.to_string());
    let mut archive = zip::ZipArchive::new(Cursor::new(zip)).map_err(|e| not_read(&e))?;
    let mut unpacked = 0;
    // At most one byte past the definition limit, counted against the archive's.
    let mut read = |archive: &mut zip::ZipArchive<Cursor<&[u8]>>, index: usize, name: &str| -> Result<Vec<u8>, ArchiveError> {
        let entry = archive.by_index(index).map_err(|e| not_read(&e))?;
        let mut bytes = Vec::new();
        entry.take(limits.definition + 1).read_to_end(&mut bytes).map_err(|e| not_read(&format!("{name}: {e}")))?;
        unpacked += bytes.len() as u64;
        if unpacked > limits.archive {
            return Err(not_read(&"it unpacks to too much"));
        }
        Ok(bytes)
    };
    let index = archive.index_for_name(MANUFACTURERS).ok_or_else(|| not_read(&"no manufacturers.json"))?;
    let mut manufacturers = read(&mut archive, index, MANUFACTURERS)?;
    manufacturers.truncate(limits.definition as usize);
    let manufacturers = String::from_utf8(manufacturers).map_err(|e| not_read(&format!("{MANUFACTURERS}: {e}")))?;
    check_format(&manufacturers)?;
    let mut import = Import::new(&manufacturers).map_err(|e| not_read(&format!("{MANUFACTURERS}: {e}")))?;
    for index in 0..archive.len() {
        let name = archive.name_for_index(index).ok_or_else(|| not_read(&"an entry is missing"))?.map_err(|e| not_read(&e))?.into_owned();
        let Some((maker, model)) = definition_of(&name) else { continue };
        let bytes = read(&mut archive, index, &name)?;
        if bytes.len() as u64 > limits.definition {
            import.unreadable();
            continue;
        }
        let Ok(text) = String::from_utf8(bytes) else {
            import.unreadable();
            continue;
        };
        check_format(&text)?;
        import.add(maker, model, &text);
    }
    let counts = import.counts;
    Ok((import.finish(source), counts))
}

/// The manufacturers' names in a zip of the Open Fixture Library.
const MANUFACTURERS: &str = "manufacturers.json";

/// The manufacturer and model keys of the definition at `name` in a zip
/// (`<manufacturer>/<model>.json`); none for any other file.
fn definition_of(name: &str) -> Option<(&str, &str)> {
    let (maker, model) = name.strip_suffix(".json")?.split_once('/')?;
    (!maker.is_empty() && !model.is_empty() && !model.contains('/')).then_some((maker, model))
}

/// Refuses a file whose `$schema` link (".../schema-12.6.0/schemas/fixture.json")
/// names another major version of the format, or no version ("none"): the
/// download then is not the format this converter reads. A file that is not a
/// JSON object is left to the import, which counts it as unreadable.
fn check_format(text: &str) -> Result<(), ArchiveError> {
    #[derive(serde::Deserialize)]
    struct Schema {
        #[serde(rename = "$schema")]
        schema: Option<serde_json::Value>,
    }
    let Ok(Schema { schema }) = serde_json::from_str::<Schema>(text) else { return Ok(()) };
    let version = schema
        .as_ref()
        .and_then(serde_json::Value::as_str)
        .and_then(|link| link.split_once("/schema-"))
        .and_then(|(_, after)| after.split('/').next())
        .filter(|version| !version.is_empty());
    match version {
        Some(version) if version.split('.').next() == Some(SCHEMA_MAJOR) => Ok(()),
        version => Err(ArchiveError::FormatChanged { version: version.unwrap_or("none").to_owned() }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::LibraryOrigin;
    use std::io::Write;

    fn zip(files: &[(&str, &str)]) -> Vec<u8> {
        let files: Vec<(&str, &[u8])> = files.iter().map(|(name, text)| (*name, text.as_bytes())).collect();
        zip_bytes(&files)
    }

    fn zip_bytes(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut out = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, bytes) in files {
            out.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
            out.write_all(bytes).unwrap();
        }
        out.finish().unwrap().into_inner()
    }

    /// Not UTF-8.
    const BINARY: &[u8] = &[0x89, b'P', b'N', b'G', 0xff, 0xfe, 0x00, 0xc3];

    fn source() -> LibrarySource {
        LibrarySource { name: "Test".into(), copyright: String::new(), url: String::new(), origin: LibraryOrigin::Downloaded, date_ms: 1, licence: String::new() }
    }

    const SCHEMA: &str = "https://raw.githubusercontent.com/OpenLightingProject/open-fixture-library/schema-12.6.0/schemas/fixture.json";

    fn definition(name: &str, categories: &str) -> String {
        format!(
            r#"{{ "$schema": "{SCHEMA}", "name": "{name}", "categories": [{categories}],
                "availableChannels": {{ "Dimmer": {{ "capability": {{ "type": "Intensity" }} }} }},
                "modes": [{{ "name": "1-channel", "channels": ["Dimmer"] }}] }}"#
        )
    }

    fn manufacturers(entries: &str) -> String {
        let schema = SCHEMA.replace("fixture.json", "manufacturers.json");
        let comma = if entries.is_empty() { "" } else { "," };
        format!(r#"{{ "$schema": "{schema}"{comma} {entries} }}"#)
    }

    #[test]
    fn a_download_becomes_a_sorted_library_without_lasers() {
        let manufacturers = &manufacturers(r#""acme": { "name": "Acme" }, "zeta": { "name": "Zeta" }"#);
        let bytes = zip(&[
            ("zeta/par.json", &definition("Par", r#""Color Changer""#)),
            ("acme/wash.json", &definition("Wash", r#""Color Changer""#)),
            ("acme/beam.json", &definition("Beam", r#""Laser""#)),
            ("acme/broken.json", "{ not json"),
            ("manufacturers.json", manufacturers.as_str()),
        ]);
        let (library, counts) = from_zip(&bytes, source()).unwrap();
        let names: Vec<_> = library.fixtures.iter().map(|f| format!("{} {}", f.manufacturer, f.name)).collect();
        assert_eq!(names, ["Acme Wash", "Zeta Par"]);
        assert_eq!(counts, ImportCounts { lasers: 1, unreadable: 1, ..ImportCounts::default() });
    }

    #[test]
    fn a_download_in_another_major_version_of_the_format_is_refused() {
        let newer = definition("Par", "").replace("schema-12.6.0", "schema-13.0.0");
        let bytes = zip(&[("manufacturers.json", &manufacturers("")), ("acme/par.json", &newer)]);
        assert_eq!(from_zip(&bytes, source()).map(|_| ()), Err(ArchiveError::FormatChanged { version: "13.0.0".into() }));
        assert!(matches!(from_zip(b"not a zip", source()), Err(ArchiveError::NotRead(_))));
        assert!(matches!(from_zip(&zip(&[("acme/par.json", &definition("Par", ""))]), source()), Err(ArchiveError::NotRead(_))));
    }

    #[test]
    fn a_download_whose_files_name_no_format_version_is_refused() {
        let none = || Err(ArchiveError::FormatChanged { version: "none".into() });
        let unlinked = definition("Par", "").replace(&format!(r#""$schema": "{SCHEMA}","#), "");
        let bytes = zip(&[("manufacturers.json", &manufacturers("")), ("acme/par.json", &unlinked)]);
        assert_eq!(from_zip(&bytes, source()).map(|_| ()), none());
        let master = definition("Par", "").replace("schema-12.6.0", "master");
        let bytes = zip(&[("manufacturers.json", &manufacturers("")), ("acme/par.json", &master)]);
        assert_eq!(from_zip(&bytes, source()).map(|_| ()), none());
        let bytes = zip(&[("manufacturers.json", "{}"), ("acme/par.json", &definition("Par", ""))]);
        assert_eq!(from_zip(&bytes, source()).map(|_| ()), none());
    }

    #[test]
    fn files_that_are_not_definitions_are_passed_over_unread() {
        let manufacturers = manufacturers(r#""acme": { "name": "Acme" }"#);
        let wash = definition("Wash", r#""Color Changer""#);
        let bytes = zip_bytes(&[
            ("manufacturers.json", manufacturers.as_bytes()),
            ("acme/wash.json", wash.as_bytes()),
            ("README.bin", BINARY),
            ("acme/picture.png", BINARY),
            ("acme/broken.json", BINARY),
        ]);
        let (library, counts) = from_zip(&bytes, source()).unwrap();
        assert_eq!(library.fixtures.iter().map(|f| f.name.as_str()).collect::<Vec<_>>(), ["Wash"]);
        assert_eq!(counts, ImportCounts { unreadable: 1, ..ImportCounts::default() });
    }

    #[test]
    fn only_definitions_count_against_the_archive_s_size_and_a_long_one_is_unreadable() {
        let manufacturers = manufacturers(r#""acme": { "name": "Acme" }"#);
        let wash = definition("Wash", r#""Color Changer""#);
        let long = definition(&"L".repeat(1000), r#""Color Changer""#);
        let big = vec![b'x'; 4000];
        let limits = Limits { definition: 1000, archive: (manufacturers.len() + wash.len() + 1001) as u64 };
        let bytes = zip_bytes(&[
            ("manufacturers.json", manufacturers.as_bytes()),
            ("notes/big.txt", &big),
            ("acme/wash.json", wash.as_bytes()),
            ("acme/long.json", long.as_bytes()),
        ]);
        let (library, counts) = from_zip_within(&bytes, source(), limits).unwrap();
        assert_eq!(library.fixtures.len(), 1);
        assert_eq!(counts, ImportCounts { unreadable: 1, ..ImportCounts::default() });
        // A definition cut inside a character at the limit is not read either.
        let cut = format!("{}é", " ".repeat(999));
        let bytes = zip_bytes(&[("manufacturers.json", manufacturers.as_bytes()), ("acme/cut.json", cut.as_bytes())]);
        assert_eq!(from_zip_within(&bytes, source(), limits).unwrap().1.unreadable, 1);
        // Definitions past the archive's size are refused.
        let tight = Limits { archive: (manufacturers.len() + wash.len()) as u64, ..limits };
        let bytes = zip_bytes(&[("manufacturers.json", manufacturers.as_bytes()), ("acme/wash.json", wash.as_bytes()), ("acme/par.json", wash.as_bytes())]);
        assert!(matches!(from_zip_within(&bytes, source(), tight), Err(ArchiveError::NotRead(_))));
    }

    #[test]
    fn a_definition_path_is_one_maker_and_one_model() {
        assert_eq!(definition_of("acme/wash.json"), Some(("acme", "wash")));
        for name in ["manufacturers.json", "acme/wash.png", "acme/sub/wash.json", "/wash.json", "acme/.json", "acme/", "README.md"] {
            assert_eq!(definition_of(name), None, "{name}");
        }
    }
}
