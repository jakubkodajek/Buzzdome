// A window of the editor about one slide (its Edit dialog, the trim window
// of its sound or video) whose subject a change made meanwhile took away:
// an AI reply that removed the slide, a picked picture that replaced the
// video. The window is no longer drawn, so it is closed too, or the keys
// would stay off with no window to close, and Undo would bring it back
// unasked; the quizmaster is told, as what was typed there is gone.

import { useEffect, useState } from "react";
import { useApp } from "../app-context";
import { useLatest } from "../hooks";
import type { StringKey } from "../i18n";

/**
 * Closes (`close`) a window that is `asked` for but cannot be `drawn` any
 * more, and says `message` once for it, unless the whole quiz closed
 * (`quizOpen` false). Gives whether the window is open and drawn, which
 * then takes the keys.
 */
export function useClosedWhenGone(asked: boolean, drawn: boolean, quizOpen: boolean, close: () => void, message: StringKey): boolean {
  const { caution, t } = useApp();
  const [gone, setGone] = useState(0);
  if (asked && !drawn) {
    close();
    if (quizOpen) setGone((n) => n + 1);
  }
  // Said once for each window closed, not again when the language changes.
  const say = useLatest({ caution, t, message });
  useEffect(() => {
    if (gone > 0) say.current.caution(say.current.t(say.current.message));
  }, [gone, say]);
  return asked && drawn;
}
