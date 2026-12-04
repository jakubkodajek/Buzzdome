// A team renamed in the Teams tab's name cell. The cell shows the show's
// name after every try, not what was typed: a refused rename (the journal
// refuses writes, the show is busy) or a name the core cleaned up back to
// the old one must not look applied.

/** What became of a rename: refused, or taken with the name the show has now. */
export type RenameOutcome = { taken: false } | { taken: true; nameNow: string };

/** The name the cell shows once a rename from `before` came back. */
export function nameAfterRename(outcome: RenameOutcome, before: string): string {
  return outcome.taken ? outcome.nameNow : before;
}
