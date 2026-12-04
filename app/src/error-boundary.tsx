import { Component, type ReactNode } from "react";
import { storedLookIsDark } from "./director/look";
import type { Translate } from "./i18n";
import { thrownText } from "./messages";
import { NoticeBox } from "./notice";

interface Props {
  /** What shows instead of `children` after one failed to render, given the error's message and a way to try again. */
  fallback: (message: string, retry: () => void) => ReactNode;
  /** Told of every render error, once. */
  onError?: (message: string) => void;
  /** Tried again by itself when this changes, such as the slide it draws. */
  resetOn?: unknown;
  children: ReactNode;
}

/**
 * Keeps a render error in one part of a window from blanking the whole
 * window: the part shows `fallback` until it is tried again, `resetOn`
 * changes or the boundary is given another `key`.
 */
export class ErrorBoundary extends Component<Props, { message: string | null }> {
  state = { message: null as string | null };

  static getDerivedStateFromError(error: unknown) {
    return { message: thrownText(error) };
  }

  componentDidCatch(error: unknown) {
    console.error(error);
    this.props.onError?.(thrownText(error));
  }

  componentDidUpdate(previous: Props, previousState: { message: string | null }) {
    // An error caught in this very render, as `resetOn` changed, stays: trying at once would fail and report it again.
    const failedBefore = previousState.message !== null && this.state.message !== null;
    if (failedBefore && !Object.is(previous.resetOn, this.props.resetOn)) this.setState({ message: null });
  }

  render() {
    const { message } = this.state;
    return message === null ? this.props.children : this.props.fallback(message, () => this.setState({ message: null }));
  }
}

/**
 * A boundary for a part that the window does without when it fails, such
 * as a banner or a bar: it draws nothing in its place, adds no element of
 * its own (the layout around it stays), and tells `onError` once.
 */
export function QuietBoundary(props: { onError: (message: string) => void; resetOn?: unknown; children: ReactNode }) {
  return (
    <ErrorBoundary fallback={() => null} onError={props.onError} resetOn={props.resetOn}>
      {props.children}
    </ErrorBoundary>
  );
}

/**
 * What a window or a part of it shows after it failed to render: `text`
 * says so, `detail` is the error's message, with a button to try again;
 * `children` adds other ways out. It draws itself in the Director's look,
 * light or dark, as the window's own root that would give the look may be
 * what failed.
 */
export function RenderFailed(props: { t: Translate; text: string; detail: string; retry: () => void; children?: ReactNode }) {
  const { t, text, detail, retry, children } = props;
  return (
    <div className={storedLookIsDark() ? "director dark render-failed" : "director render-failed"}>
      <NoticeBox notice={{ text, detail }}>
        <button onClick={retry}>{t("tryAgain")}</button>
        {children}
      </NoticeBox>
    </div>
  );
}
