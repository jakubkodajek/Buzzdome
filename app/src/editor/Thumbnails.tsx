import { useEffect, useRef, useState, type FocusEvent, type MouseEvent, type ReactNode, type RefObject } from "react";
import { useApp } from "../app-context";
import { registrationPreviewView, welcomePreviewView } from "../host/preview";
import { SlideScreen } from "../host/SlideScreen";
import { SlideThumbnail } from "../host/SlideThumbnail";
import { Stage } from "../host/Stage";
import { AddIcon, ExclamationIcon, PeopleIcon, ScreenIcon } from "../icons";
import { NO_CONTEXT, welcomeOf, type SlideContext } from "../quiz";
import type { GameView, Quiz } from "../types";
import { tooltip, type Action } from "./actions";
import { FIXED_ITEMS, type FixedItem, type ProblemLevel } from "./fixed-items";

interface ThumbnailsProps {
  quiz: Quiz;
  /** Per slide, from `slideContexts`. */
  contexts: SlideContext[];
  /** The slide on the canvas. */
  current: number;
  /** The ids of the selected slides, the current one among them. */
  selected: ReadonlySet<string>;
  /** Slide ids with problems to fix. */
  problems: ReadonlySet<string>;
  /** Slide ids with warnings only (`Checked::warnings`), badged more mildly. */
  warnings: ReadonlySet<string>;
  /** The welcome item's badge (`welcomeProblemLevel`). */
  welcomeProblems: ProblemLevel | null;
  /** A click on a slide, with Ctrl (Cmd) or Shift held or not. */
  onSelect: (index: number, keys: { ctrl: boolean; shift: boolean }) => void;
  onOpen: (index: number) => void;
  /** Right click on a slide (`index`) or on the empty list below them (null). */
  onMenu: (event: MouseEvent, index: number | null) => void;
  /** The slide with id `dragged` was dropped into the gap before slide `gap` (the end when it is the count). */
  onMove: (dragged: string, gap: number) => void;
  /** What the button under the slides does: adds a question. */
  add: Action;
  /** The fixed item selected (the welcome screen or the registration), none while a slide is. */
  fixed: FixedItem | null;
  onFixed: (item: FixedItem) => void;
}

/** What each item of a list takes from `useCurrentItem`. */
export interface CurrentItemProps {
  ref: RefObject<HTMLLIElement | null> | undefined;
  tabIndex: number;
  onFocus: (e: FocusEvent<HTMLLIElement>) => void;
  onBlur: (e: FocusEvent<HTMLLIElement>) => void;
}

/**
 * A list's current item (a slide, a category, a fixed item) in sight and
 * its one Tab stop (a roving tab stop); while the list has the focus, the
 * focus goes with it as the arrow keys move it, so the menu key and Enter
 * act on it. An item deleted with the focus leaves it on the page, so the
 * current item after it takes the focus then too. The list is the
 * `.thumbnails` box around the items (its parts, such as the fixed items
 * and the slides, are one list), else the items' parent.
 */
export function useCurrentItem<K extends string | number>(current: K | null): (key: K) => CurrentItemProps {
  const currentItem = useRef<HTMLLIElement>(null);
  // The current item as last shown, to act once each time it changes.
  const shown = useRef<{ element: HTMLLIElement; current: K | null } | null>(null);
  // The item that had the focus last, until the focus went to another control.
  const focusedItem = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    const element = currentItem.current;
    if (!element || (shown.current?.element === element && shown.current.current === current)) return;
    shown.current = { element, current };
    element.scrollIntoView({ block: "nearest" });
    const focused = document.activeElement;
    const list = element.closest(".thumbnails") ?? element.parentElement;
    const inList = focused instanceof HTMLLIElement && list?.contains(focused);
    const lostWithItem = focused === document.body && focusedItem.current !== null && !focusedItem.current.isConnected;
    if (focused !== element && (inList || lostWithItem)) element.focus();
  });
  return (key: K) => ({
    ref: key === current ? currentItem : undefined,
    tabIndex: key === current ? 0 : -1,
    onFocus: (e: FocusEvent<HTMLLIElement>) => {
      focusedItem.current = e.currentTarget;
    },
    onBlur: (e: FocusEvent<HTMLLIElement>) => {
      if (e.relatedTarget) focusedItem.current = null;
    },
  });
}

/** The slides down the left side: click to select (Ctrl or Shift for several), drag to reorder. */
export function Thumbnails({ quiz, contexts, current, selected, problems, warnings, welcomeProblems, onSelect, onOpen, onMenu, onMove, add, fixed, onFixed }: ThumbnailsProps) {
  const { t } = useApp();
  // While dragging: the slide dragged and the gap (0..count) it would drop into.
  const [drag, setDrag] = useState<{ from: number; gap: number } | null>(null);
  // One Tab stop over the fixed items and the slides, which the arrow keys go through in this order.
  const item = useCurrentItem<FixedItem | number>(fixed ?? current);
  // Gaps next to a slide dragged alone would leave it where it is: no marker.
  const alone = drag !== null && !(selected.size > 1 && selected.has(quiz.slides[drag.from]?.id ?? ""));
  const gap = drag && !(alone && (drag.gap === drag.from || drag.gap === drag.from + 1)) ? drag.gap : null;

  const drop = () => {
    if (!drag) return;
    setDrag(null);
    const dragged = quiz.slides[drag.from];
    if (dragged) onMove(dragged.id, drag.gap);
  };

  return (
    <nav
      className="thumbnails"
      aria-label={t("slides")}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu(e, null);
      }}
    >
      <FixedItems quiz={quiz} selected={fixed} onSelect={onFixed} welcomeProblems={welcomeProblems} item={item} />
      <ol>
        {quiz.slides.map((slide, i) => (
          <li
            key={slide.id}
            {...item(i)}
            aria-selected={selected.has(slide.id)}
            className={[
              "thumbnail",
              fixed !== null ? "" : i === current ? "selected" : selected.has(slide.id) ? "selected also" : "",
              gap === i ? "drop-before" : "",
              gap === i + 1 && i === quiz.slides.length - 1 ? "drop-after" : "",
            ].join(" ")}
            draggable
            onClick={(e) => onSelect(i, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey })}
            onDoubleClick={() => onOpen(i)}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              // The menu acts on the selection, so a slide outside it is selected alone first.
              if (!selected.has(slide.id)) onSelect(i, { ctrl: false, shift: false });
              onMenu(e, i);
            }}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", slide.id);
              setDrag({ from: i, gap: i });
            }}
            onDragOver={(e) => {
              if (!drag) return;
              e.preventDefault();
              const rect = e.currentTarget.getBoundingClientRect();
              const gap = e.clientY > rect.top + rect.height / 2 ? i + 1 : i;
              setDrag((current) => (current && current.gap !== gap ? { ...current, gap } : current));
            }}
            onDrop={(e) => {
              e.preventDefault();
              drop();
            }}
            onDragEnd={() => setDrag(null)}
          >
            <span className="thumbnail-number">{i + 1}</span>
            <div className="thumbnail-frame">
              <SlideThumbnail
                className="thumbnail-stage"
                slide={slide}
                index={i}
                count={quiz.slides.length}
                context={contexts[i]}
              />
              {problems.has(slide.id) ? (
                <ProblemBadge level="problem" title={t("slideHasProblems")} />
              ) : (
                warnings.has(slide.id) && <ProblemBadge level="warning" title={t("slideHasWarnings")} />
              )}
            </div>
          </li>
        ))}
      </ol>
      <button type="button" className="add-slide" title={tooltip(add)} aria-label={add.label} disabled={add.disabled} onClick={add.run}>
        <AddIcon />
      </button>
    </nav>
  );
}

/** The badge of a list item with problems to fix or warnings only. */
function ProblemBadge({ level, title }: { level: ProblemLevel; title: string }) {
  return (
    <span className={level === "warning" ? "thumbnail-problem warning" : "thumbnail-problem"} title={title}>
      <ExclamationIcon />
    </span>
  );
}

const FIXED_ICON: Record<FixedItem, ReactNode> = { welcome: <ScreenIcon />, registration: <PeopleIcon /> };

/**
 * The welcome screen and the registration above the slides, which every
 * show opens on: a click shows one on the canvas and its properties. The
 * welcome screen is greyed out while the quiz does not open on it.
 */
function FixedItems({
  quiz,
  selected,
  onSelect,
  welcomeProblems,
  item: itemProps,
}: {
  quiz: Quiz;
  selected: FixedItem | null;
  onSelect: (item: FixedItem) => void;
  welcomeProblems: ProblemLevel | null;
  /** The list's roving Tab stop (`useCurrentItem`), shared with the slides. */
  item: (key: FixedItem) => CurrentItemProps;
}) {
  const { t } = useApp();
  const welcome = welcomeOf(quiz);
  const views: Record<FixedItem, GameView> = {
    welcome: welcomePreviewView(welcome, quiz.title, quiz.slides.length),
    registration: registrationPreviewView(quiz.title, quiz.slides.length),
  };
  const titles: Record<FixedItem, string> = { welcome: t("welcomeThumbnail"), registration: t("registrationThumbnail") };
  return (
    <ol className="fixed-items" aria-label={t("showStartScreens")}>
      {FIXED_ITEMS.map((item) => {
        const off = item === "welcome" && !welcome.on;
        return (
          <li
            key={item}
            {...itemProps(item)}
            title={titles[item]}
            aria-selected={selected === item}
            className={["thumbnail", selected === item ? "selected" : "", off ? "off" : ""].join(" ")}
            onClick={() => onSelect(item)}
            onContextMenu={(e) => {
              // No slide menu here: it is no slide.
              e.preventDefault();
              e.stopPropagation();
            }}
          >
            <span className="fixed-item-icon">{FIXED_ICON[item]}</span>
            <div className="thumbnail-frame">
              <Stage className="thumbnail-stage" screen="welcome" slide={null} mode="thumbnail">
                <SlideScreen view={views[item]} context={NO_CONTEXT} clock={null} mode="thumbnail" />
              </Stage>
              {off && <span className="thumbnail-chip">{t("welcomeOff")}</span>}
              {item === "welcome" && welcomeProblems && (
                <ProblemBadge level={welcomeProblems} title={t(welcomeProblems === "problem" ? "welcomeHasProblems" : "welcomeHasWarnings")} />
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
