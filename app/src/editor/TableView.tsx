import { memo, useCallback, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { ANSWER_LETTERS } from "../answers";
import { TEXT_LIMITS } from "../bindings/Constants";
import { useApp } from "../app-context";
import type { StringKey } from "../i18n";
import { useLatest } from "../hooks";
import { isCorrect, sameContext, slideContexts, slideTitle, type SlideContext } from "../quiz";
import { createStore, useStore } from "../store";
import type { Category, Quiz, Slide } from "../types";
import type { Action } from "./actions";
import { ContextMenu } from "./controls";
import { slideProperties, type SlideEditing } from "./properties";
import { addAnswer, headlineField, setAnswerAt, setHeadline, setNotes } from "./slides";

type ColumnId = "answers" | "correct" | "time" | "points" | "pointsEnd" | "penalty" | "notes";

const COLUMNS: [ColumnId, StringKey][] = [
  ["answers", "answersField"],
  ["correct", "propCorrectAnswer"],
  ["time", "propAnswerTime"],
  ["points", "propPointsStart"],
  ["pointsEnd", "propPointsEnd"],
  ["penalty", "propPenalty"],
  ["notes", "notes"],
];

/** The keys held with a click on a row: none for focus coming in by Tab. */
type ClickKeys = { ctrl: boolean; shift: boolean };
const NO_KEYS: ClickKeys = { ctrl: false, shift: false };

/** The categories of a quiz without any, one array so rows are not drawn again for a new empty one. */
const NO_CATEGORIES: readonly Category[] = [];

/** The columns hidden, kept while the editor is not shown (a test run, the Director). */
const hiddenColumns = createStore<ReadonlySet<ColumnId>>(new Set());

interface TableViewProps {
  quiz: Quiz;
  /** The place of the slide on the canvas. */
  current: number;
  /** The ids of the selected slides, the current one among them, as the thumbnails get them. */
  selected: ReadonlySet<string>;
  /** A click on the row at `index` (`clickSlide`), or focus coming into a row not selected (no keys). */
  onSelect: (index: number, keys: ClickKeys) => void;
  onOpen: (index: number) => void;
  /** How a row's slide is changed. */
  editingFor: (slide: Slide) => SlideEditing;
}

/**
 * The quiz as a grid, a row per slide, for typing many questions quickly.
 * Right-click the header to choose the columns.
 */
export function TableView({ quiz, current, selected, onSelect, onOpen, editingFor }: TableViewProps) {
  const { t } = useApp();
  const hidden = useStore(hiddenColumns);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const shown = (column: ColumnId) => !hidden.has(column);
  // A row is drawn again only when what it shows changes (its slide, place, context or selection), not on
  // every keystroke in another row: what it calls is the latest of the editor's, read when it is called.
  const contexts = useMemo(() => slideContexts(quiz), [quiz]);
  const latest = useLatest({ editingFor, onSelect, onOpen });
  const rowEditing = useCallback((slide: Slide, context: SlideContext, categories: readonly Category[]): SlideEditing => {
    const now = () => latest.current.editingFor(slide);
    return {
      slide,
      context,
      categories,
      update: (change, field) => now().update(change, field),
      chooseMedia: (kinds, apply) => now().chooseMedia(kinds, apply),
      trimSound: () => now().trimSound(),
      trimVideo: () => now().trimVideo(),
      normalizeSound: () => now().normalizeSound(),
      openPronunciations: (word) => now().openPronunciations?.(word),
    };
  }, [latest]);
  const select = useCallback((index: number, keys: ClickKeys) => latest.current.onSelect(index, keys), [latest]);
  const openRow = useCallback((index: number) => latest.current.onOpen(index), [latest]);

  const columnActions: Action[] = COLUMNS.map(([column, label]) => ({
    label: t(label),
    checked: shown(column),
    run: () => {
      const next = new Set(hiddenColumns.get());
      if (!next.delete(column)) next.add(column);
      hiddenColumns.set(next);
    },
  }));

  const openMenu = (e: MouseEvent) => {
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY });
  };

  return (
    <div className="table-view">
      <table className="slide-table">
        <thead onContextMenu={openMenu} title={t("columnsHint")}>
          <tr>
            <th>#</th>
            <th>{t("colType")}</th>
            <th className="wide">{t("colContent")}</th>
            {shown("answers") && ANSWER_LETTERS.map((letter) => <th key={letter}>{t("elementAnswer", { letter })}</th>)}
            {COLUMNS.slice(1).map(([column, label]) => shown(column) && <th key={column}>{t(label)}</th>)}
          </tr>
        </thead>
        <tbody>
          {quiz.slides.map((slide, i) => (
            <SlideRow
              key={slide.id}
              index={i}
              slide={slide}
              context={contexts[i]}
              categories={quiz.categories ?? NO_CATEGORIES}
              current={i === current}
              selected={selected.has(slide.id)}
              hidden={hidden}
              editingFor={rowEditing}
              onSelect={select}
              onOpen={openRow}
            />
          ))}
        </tbody>
      </table>
      {quiz.slides.length === 0 && <p className="table-empty">{t("noSlides")}</p>}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={columnActions} onClose={() => setMenu(null)} />}
    </div>
  );
}

interface SlideRowProps {
  index: number;
  slide: Slide;
  /** What the slide shows from the rest of the quiz; compared by what it shows. */
  context: SlideContext;
  /** The quiz's categories, whose look the slide can take on (the same array while they do not change). */
  categories: readonly Category[];
  /** The slide on the canvas. */
  current: boolean;
  /** Selected, as the current slide or with it (Ctrl or Shift click). */
  selected: boolean;
  hidden: ReadonlySet<ColumnId>;
  /** How the row's slide is changed: the same function on every render, whose changes go through the latest `TableViewProps.editingFor`. */
  editingFor: (slide: Slide, context: SlideContext, categories: readonly Category[]) => SlideEditing;
  onSelect: (index: number, keys: ClickKeys) => void;
  onOpen: (index: number) => void;
}

/** A slide's row, drawn again only when its props change (`sameRow`). */
const SlideRow = memo(function SlideRow({ index, slide, context, categories, current, selected, hidden, editingFor, onSelect, onOpen }: SlideRowProps) {
  const { t } = useApp();
  const editing = editingFor(slide, context, categories);
  const { update } = editing;
  const rows = slideProperties(t, editing);
  const shown = (column: ColumnId) => !hidden.has(column);
  // A click with Ctrl or Shift adds to the selection: the focus it brings into the row first does not select the row alone.
  const withKeys = useRef(false);
  const focus = () => {
    if (!withKeys.current && !selected) onSelect(index, NO_KEYS);
  };
  const click = (e: MouseEvent) => {
    withKeys.current = false;
    onSelect(index, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey });
  };
  const q = slide.type === "question" ? slide : null;
  const cell = (column: ColumnId, content: ReactNode) => shown(column) && <td className={q ? "" : "na"}>{content}</td>;

  return (
    <tr
      className={current ? "selected" : selected ? "selected also" : ""}
      aria-selected={selected}
      onMouseDownCapture={(e) => (withKeys.current = e.ctrlKey || e.metaKey || e.shiftKey)}
      onFocusCapture={focus}
      onClick={click}
    >
      <th scope="row" className="row-number" onDoubleClick={() => onOpen(index)}>
        {index + 1}
      </th>
      <td>{rows.type.control}</td>
      <td className="wide">
        <input
          aria-label={t("colContent")}
          maxLength={TEXT_LIMITS[headlineField(slide)]}
          value={slideTitle(slide)}
          onChange={(e) => {
            const text = e.target.value;
            update((s) => setHeadline(s, text), "text");
          }}
        />
      </td>
      {shown("answers") &&
        ANSWER_LETTERS.map((letter, i) => {
          // The answers, then a cell to type a new one into if the mode allows one.
          const editable = q !== null && (i < q.answers.length || (i === q.answers.length && addAnswer(q) !== q));
          return (
            <td key={letter} className={editable ? (isCorrect(q, i) ? "correct" : "") : "na"}>
              {editable && (
                <input
                  aria-label={t("elementAnswer", { letter })}
                  maxLength={TEXT_LIMITS.answer}
                  value={q.answers[i] ?? ""}
                  onChange={(e) => {
                    const text = e.target.value;
                    update((s) => (s.type === "question" ? setAnswerAt(s, i, text) : s), `answer${i}`);
                  }}
                />
              )}
            </td>
          );
        })}
      {cell("correct", q && rows.correctAnswer(q).control)}
      {cell("time", q && rows.answerTime(q).control)}
      {cell("points", q && rows.pointsStart(q).control)}
      {cell(
        "pointsEnd",
        q && (
          <span className="falling-cell">
            {rows.falling(q).control}
            {q.pointsEnd !== null && rows.pointsEnd(q).control}
          </span>
        ),
      )}
      {cell("penalty", q && rows.penalty(q).control)}
      {shown("notes") && (
        <td>
          <input
            aria-label={t("notes")}
            maxLength={TEXT_LIMITS.notes}
            value={slide.notes}
            onChange={(e) => {
              const notes = e.target.value;
              update((s) => setNotes(s, notes), "notes");
            }}
          />
        </td>
      )}
    </tr>
  );
}, sameRow);

function sameRow(a: SlideRowProps, b: SlideRowProps): boolean {
  return (
    a.index === b.index &&
    a.slide === b.slide &&
    sameContext(a.context, b.context) &&
    a.categories === b.categories &&
    a.current === b.current &&
    a.selected === b.selected &&
    a.hidden === b.hidden &&
    a.editingFor === b.editingFor &&
    a.onSelect === b.onSelect &&
    a.onOpen === b.onOpen
  );
}
