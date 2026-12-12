//! Every text of the shared read-aloud corpus (the reading reviews' inputs,
//! BF322 onwards) and how it is read, in `snapshot.tsv`: a change to any
//! reading shows in that file's diff. Rows were seeded with the best of
//! the readings before the pronunciation list and its reviews, and main's
//! (the text as written) where none was right.
//!
//! To take a change on purpose: `SNAPSHOT_WRITE=1 cargo test -p voice
//! --test corpus_snapshot`, then review every changed row.

use quiz_core::QuizLanguage;
use voice::Line;

const SNAPSHOT: &str = include_str!("snapshot.tsv");

fn read(kind: &str, text: &str) -> String {
    let language = if kind.starts_with("cs") { QuizLanguage::Cs } else { QuizLanguage::En };
    if !kind.ends_with('L') {
        return voice::speech::spoken(text, language);
    }
    let mut parts = text.split(";;").map(str::to_string);
    let question = parts.next().unwrap_or_default();
    let line = Line { title: String::new(), question, answers: parts.collect(), correct: false, language, voice: 0, speed: 100 };
    line.parts().into_iter().map(|part| part.words).collect::<Vec<_>>().join(" | ")
}

#[test]
fn every_corpus_text_reads_as_its_snapshot() {
    let mut header = String::new();
    let mut rows = Vec::new();
    let mut wrong = Vec::new();
    for row in SNAPSHOT.lines() {
        if row.starts_with('#') {
            header = row.to_string();
            continue;
        }
        let mut columns = row.splitn(3, '\t');
        let (Some(kind), Some(text), Some(expected)) = (columns.next(), columns.next(), columns.next()) else {
            panic!("a row needs three columns: {row}");
        };
        let said = read(kind, text);
        if said != expected {
            wrong.push(format!("{kind}|{text}\n   said: {said}\n   want: {expected}"));
        }
        rows.push(format!("{kind}\t{text}\t{said}"));
    }
    if std::env::var_os("SNAPSHOT_WRITE").is_some() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/snapshot.tsv");
        std::fs::write(path, format!("{header}\n{}\n", rows.join("\n"))).expect("snapshot written");
        return;
    }
    assert!(wrong.is_empty(), "{} of {} read otherwise than their snapshot:\n{}", wrong.len(), rows.len(), wrong.join("\n"));
}
