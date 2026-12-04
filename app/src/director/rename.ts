// A team renamed in the Teams tab's name cell. The cell shows the show's
// name after every try, not what was sent: a refused rename (the journal
// refuses writes, the show is busy) or a name the core cleaned up back to
// the old one must not look applied. Text typed again while the answer was
// on its way stays.

/** The cell's typed text once the answer to renaming to `sent` came back: none (the show's name) while it is still what was sent. */
export function draftAfterRename(draft: string | null, sent: string): string | null {
  return draft === sent ? null : draft;
}
