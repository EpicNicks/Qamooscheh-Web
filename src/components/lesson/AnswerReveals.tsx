import { useId, type ComponentType } from "react";
import { AnnotatedText } from "./AnnotatedText";
import { SentenceRomanization } from "./SentenceRomanization";
import { ForumIcon, SchoolIcon, TargetIcon, type IconProps } from "../common/icons";
import { displayDirection } from "../../domain/annotation";
import { EMPTY_HINT_MAP, PLAIN_TEXT, type TextDisplaySettings, type WordHint } from "../../domain/romanization";
import { revealActionLabel, revealPanelId, type AnswerReveal, type AnswerRevealKind } from "../../domain/answerReveals";
import styles from "./AnswerReveals.module.css";

const ICON: Record<AnswerRevealKind, ComponentType<IconProps>> = {
  closest: TargetIcon,
  textbook: SchoolIcon,
  informal: ForumIcon,
};

export interface AnswerRevealsProps {
  /** domain/answerReveals.ts's answerReveals, in display order — renders nothing when empty. */
  reveals: readonly AnswerReveal[];
  /** Which are open. */
  open: ReadonlySet<AnswerRevealKind>;
  onToggle: (reveal: AnswerReveal) => void;
  /** Prefix for the opened elements' ids (revealPanelId), so each button points at what it opened. */
  idBase?: string;
  hintMap?: ReadonlyMap<string, WordHint>;
  textSettings?: TextDisplaySettings;
  tags?: readonly string[];
}

/**
 * The "Closest answer" / "Textbook answer" / "Informal answer" icon buttons
 * under an answer's feedback (issue #167), and the textbook and informal
 * answers once opened, each under a heading with its label. The closest
 * answer opens in the feedback box itself (AnswerFeedback). Free: revealing
 * changes no XP, attempt or schedule and sends nothing.
 */
export function AnswerReveals({ reveals, open, onToggle, idBase: givenIdBase, hintMap = EMPTY_HINT_MAP, textSettings = PLAIN_TEXT, tags }: AnswerRevealsProps) {
  const ownIdBase = useId();
  const idBase = givenIdBase ?? ownIdBase;
  if (reveals.length === 0) return null;

  return (
    <div className={styles.wrap}>
      <div className={styles.buttons}>
        {reveals.map((reveal) => {
          const Icon = ICON[reveal.kind];
          const expanded = open.has(reveal.kind);
          return (
            <button
              key={reveal.kind}
              type="button"
              className={styles.button}
              onClick={() => onToggle(reveal)}
              aria-label={revealActionLabel(reveal.kind, expanded)}
              aria-expanded={expanded}
              aria-controls={expanded ? revealPanelId(idBase, reveal.kind) : undefined}
            >
              <Icon size="1.1em" />
              <span>{reveal.label}</span>
            </button>
          );
        })}
      </div>
      {reveals
        .filter((reveal) => reveal.kind !== "closest" && open.has(reveal.kind))
        .map((reveal) => {
          const id = revealPanelId(idBase, reveal.kind);
          return (
            <section key={reveal.kind} id={id} className={styles.revealed} aria-labelledby={`${id}-heading`}>
              <h3 id={`${id}-heading`} className={styles.heading}>
                {reveal.label}
              </h3>
              <div className={styles.line} dir={displayDirection(reveal.text, textSettings.display)}>
                <SentenceRomanization text={reveal.text} authored={null} hintMap={hintMap} settings={textSettings} tags={tags} />
                <span className={styles.text}>
                  <AnnotatedText text={reveal.text} hintMap={hintMap} settings={textSettings} tags={tags} />
                </span>
              </div>
            </section>
          );
        })}
    </div>
  );
}
