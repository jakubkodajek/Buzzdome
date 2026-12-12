import { useEffect, useRef, useState } from "react";
import { ANSWER_LETTERS } from "../answers";
import { useApp } from "../app-context";
import { TEXT_LIMITS } from "../bindings/Constants";
import { CrossIcon } from "../icons";
import { hasTitle, isCorrect, SLIDE_TYPE_LABEL } from "../quiz";
import type { QuestionSlide, Slide } from "../types";
import { Dialog } from "./controls";
import type { ElementId } from "./elements";
import { changeTextBox } from "./layout-edits";
import { answerLimits, removeAnswer, setAnswerAt, toggleCorrect } from "./slides";

const FORM_ID = "edit-slide";

/** The slide's main text, the first of them it has. */
const MAIN_FIELDS = '[data-field="question"], [data-field="title"], [data-field="text"]';

/**
 * The slide's texts in one form: the question and its answers with the
 * right one ticked, the title and text, or the explanation, and the notes. OK applies them
 * as one change, the texts changed from the slide the dialog `opened` on
 * (`setEditedTexts`); Cancel leaves the slide as it was.
 */
export function EditSlideDialog(props: {
  slide: Slide;
  focus: ElementId;
  onApply: (opened: Slide, edited: Slide) => void;
  onClose: () => void;
}) {
  const { slide, focus, onApply, onClose } = props;
  const { t } = useApp();
  const [opened] = useState(slide);
  const [draft, setDraft] = useState(opened);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    // Start where the quizmaster double-clicked, else in the slide's main text, at its end so typing adds to it.
    const field =
      form.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-field="${focus}"]`) ??
      form.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>(MAIN_FIELDS);
    if (!field) return;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }, [focus]);

  return (
    <Dialog
      title={t("editSlideTitle", { type: t(SLIDE_TYPE_LABEL[slide.type]) })}
      onClose={onClose}
      dirty={draft !== opened}
      footer={(cancel) => (
        <>
          <button type="submit" form={FORM_ID} className="primary">
            {t("ok")}
          </button>
          <button type="button" onClick={cancel}>
            {t("cancel")}
          </button>
        </>
      )}
    >
      <form
        ref={form}
        id={FORM_ID}
        className="edit-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft !== opened) onApply(opened, draft);
          onClose();
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.shiftKey || e.altKey) return;
          // Ctrl+Enter confirms from a multi-line field too; Enter in an answer goes on to the next one, as in a list, and confirms after the last.
          const answer = e.target instanceof HTMLInputElement ? /^answer-(\d+)$/.exec(e.target.dataset.field ?? "") : null;
          if (!(e.ctrlKey || e.metaKey) && !answer) return;
          e.preventDefault();
          const next = answer && !(e.ctrlKey || e.metaKey) ? e.currentTarget.querySelector<HTMLInputElement>(`[data-field="answer-${Number(answer[1]) + 1}"]:not(:disabled)`) : null;
          if (next) next.focus();
          else e.currentTarget.requestSubmit();
        }}
      >
        {draft.type === "question" && <QuestionFields question={draft} onChange={setDraft} />}
        {hasTitle(draft) && (
          <label className="field">
            <span>{t("slideTitleField")}</span>
            {/* Several lines, as the properties panel's: a line break typed in a title shows on the slide. */}
            <textarea data-field="title" rows={2} maxLength={TEXT_LIMITS.title} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          </label>
        )}
        {draft.type === "billboard" && (
          <label className="field">
            <span>{t("slideTextField")}</span>
            <textarea data-field="text" rows={4} maxLength={TEXT_LIMITS.text} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
          </label>
        )}
        {draft.type === "explanation" && (
          <label className="field">
            <span>{t("explanationField")}</span>
            <textarea
              data-field="text"
              rows={6}
              maxLength={TEXT_LIMITS.text}
              placeholder={t("explanationPlaceholder")}
              value={draft.text}
              onChange={(e) => setDraft({ ...draft, text: e.target.value })}
            />
          </label>
        )}
        <TextBoxFields slide={draft} onChange={setDraft} />
        <label className="field">
          <span>{t("notes")}</span>
          <textarea rows={3} maxLength={TEXT_LIMITS.notes} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
        </label>
      </form>
    </Dialog>
  );
}

/** The text boxes of the slide's free layout, numbered when it has several. */
function TextBoxFields({ slide, onChange }: { slide: Slide; onChange: (slide: Slide) => void }) {
  const { t } = useApp();
  const boxes = (slide.layout ?? []).flatMap((item, i) => (item.kind === "text" ? [{ i, text: item.text }] : []));
  return boxes.map(({ i, text }, n) => (
    <label key={i} className="field">
      <span>{boxes.length > 1 ? `${t("textBox")} ${n + 1}` : t("textBox")}</span>
      <textarea
        data-field={`item-${i}`}
        rows={3}
        maxLength={TEXT_LIMITS.text}
        placeholder={t("textBoxPlaceholder")}
        value={text}
        onChange={(e) => onChange(changeTextBox(slide, i, { text: e.target.value }))}
      />
    </label>
  ));
}

function QuestionFields({ question, onChange }: { question: QuestionSlide; onChange: (question: QuestionSlide) => void }) {
  const { t } = useApp();
  const count = question.answers.length;
  // A row per answer the mode allows (or the file has).
  const letters = ANSWER_LETTERS.slice(0, Math.max(answerLimits(question.mode).most, count));
  return (
    <>
      <label className="field">
        <span>{t("questionField")}</span>
        <textarea data-field="question" rows={3} maxLength={TEXT_LIMITS.question} value={question.text} onChange={(e) => onChange({ ...question, text: e.target.value })} />
      </label>
      <fieldset className="answer-rows">
        <legend>{t("answersField")}</legend>
        {letters.map((letter, i) => {
          // Rows past the answers are greyed; the first of them takes a new answer.
          const used = i < count;
          const toggled = toggleCorrect(question, i);
          const keptOne = used && toggled === question;
          return (
            <div key={letter} className={used ? "answer-row" : "answer-row unused"}>
              <span className={`answer-letter answer-${i}`}>{letter}</span>
              <label className="answer-correct" title={keptOne ? t("keepOneCorrect") : undefined}>
                <input
                  type="checkbox"
                  checked={isCorrect(question, i)}
                  disabled={!used || keptOne}
                  onChange={() => onChange(toggled)}
                />
                {t("correctAnswer")}
              </label>
              <input
                data-field={`answer-${i}`}
                aria-label={t("elementAnswer", { letter })}
                placeholder={i === count ? t("addAnswer") : ""}
                maxLength={TEXT_LIMITS.answer}
                disabled={i > count}
                value={question.answers[i] ?? ""}
                onChange={(e) => onChange(setAnswerAt(question, i, e.target.value))}
              />
              {/* Off the Tab order, so Tab goes from an answer to the next one's tick and text; by keys, the properties' answer count removes answers. */}
              <button
                type="button"
                className="mini"
                tabIndex={-1}
                title={t("removeAnswer")}
                aria-label={`${t("removeAnswer")} ${letter}`}
                disabled={!used || removeAnswer(question, i) === question}
                onClick={() => onChange(removeAnswer(question, i))}
              >
                <CrossIcon />
              </button>
            </div>
          );
        })}
        <p className="answer-rows-hint">{t("answersFieldHint")}</p>
      </fieldset>
    </>
  );
}
