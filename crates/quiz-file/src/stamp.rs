//! What a file looked like when it was last read or written, so the app can
//! tell later whether another program changed it meanwhile: its size and
//! modification time. Not a hash: quiz files with video are large, and a
//! file copied over another keeps a time of its own.

use serde::{Deserialize, Serialize};
use std::io;
use std::path::Path;
use std::time::UNIX_EPOCH;

/// A file's size and modification time (`file_stamp`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileStamp {
    /// Size in bytes.
    pub size: u64,
    /// Modification time in milliseconds since 1970; 0 for a time before it.
    pub modified_ms: u64,
}

/// The stamp of the file `path`, or none when nothing is there. A file
/// whose modification time the system cannot give is an error.
pub fn file_stamp(path: &Path) -> io::Result<Option<FileStamp>> {
    let meta = match path.metadata() {
        Ok(meta) => meta,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e),
    };
    let modified = meta.modified()?;
    let modified_ms = modified.duration_since(UNIX_EPOCH).map_or(0, |since| u64::try_from(since.as_millis()).unwrap_or(u64::MAX));
    Ok(Some(FileStamp { size: meta.len(), modified_ms }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;
    use std::time::{Duration, SystemTime};

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("quiz-file-stamp-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_file_read_twice_has_the_same_stamp() {
        let dir = temp("same");
        let file = dir.join("a.quiz");
        fs::write(&file, b"one").unwrap();
        let first = file_stamp(&file).unwrap().unwrap();
        assert_eq!(first.size, 3);
        assert_eq!(file_stamp(&file).unwrap(), Some(first));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_file_written_over_has_another_stamp() {
        let dir = temp("rewritten");
        let file = dir.join("a.quiz");
        fs::write(&file, b"one").unwrap();
        let before = file_stamp(&file).unwrap();
        fs::write(&file, b"another quiz").unwrap();
        assert_ne!(file_stamp(&file).unwrap(), before, "another size");
        // The same size, copied over with a time of its own.
        let same_size = file_stamp(&file).unwrap();
        fs::write(&file, b"yet another!").unwrap();
        let earlier = SystemTime::now() - Duration::from_secs(3600);
        fs::File::options().write(true).open(&file).unwrap().set_modified(earlier).unwrap();
        assert_ne!(file_stamp(&file).unwrap(), same_size, "another time");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_missing_file_has_no_stamp() {
        let dir = temp("missing");
        assert_eq!(file_stamp(&dir.join("gone.quiz")).unwrap(), None);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_stamp_reads_back_as_written() {
        let stamp = FileStamp { size: 42, modified_ms: 1_700_000_000_123 };
        let json = serde_json::to_string(&stamp).unwrap();
        assert_eq!(json, r#"{"size":42,"modifiedMs":1700000000123}"#);
        assert_eq!(serde_json::from_str::<FileStamp>(&json).unwrap(), stamp);
    }
}
