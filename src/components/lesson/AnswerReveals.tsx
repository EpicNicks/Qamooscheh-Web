import { useId, type ComponentType, type ReactNode } from "react";
import { AnnotatedText } from "./AnnotatedText";
import { SentenceRomanization } from "./SentenceRomanization";
import { PlayAudioButton } from "./PlayAudioButton";
import { ExpandMoreIcon, ForumIcon, SchoolIcon, TargetIcon, type IconProps } from "../common/icons";
import { displayDirection } from "../../domain/annotation";
import { EMPTY_HINT_MAP, PLAIN_TEXT, type TextDisplaySettings, type WordHint } from "../../domain/romanization";
import { revealActionLabel, revealPanelId, type AnswerReveal, type AnswerRevealKind } from "../../domain/answerReveals";
import styles from "./AnswerReveals.module.css";

const ICON: Record<AnswerRevealKind, ComponentType<IconProps>> = {
  closest: TargetIcon,
  textbook: SchoolIcon,
  informal: ForumIcon,
};

/** A reveal's play button: what it plays, and whether that's playing now (PlayAudioButton). */
export interface RevealPlayer {
  status: "idle" | "playing";
  play: () => void;
  playSlow?: () => void;
}

export interface AnswerRevealsProps {
  /** domain/answerReveals.ts's answerReveals, in display order — renders nothing when empty. */
  reveals: readonly AnswerReveal[];
  /** Which are open. */
  open: ReadonlySet<AnswerRevealKind>;
  onToggle: (reveal: AnswerReveal) => void;
  /** The play button beside a reveal, or null for none (it has no recording). Omit for no play buttons at all. */
  playerFor?: (reveal: AnswerReveal) => RevealPlayer | null;
  /** What the open Closest answer card shows (AnswerFeedback's closest answer, Also accepted and Your answer). Without it, the closest answer's own text. */
  closestBody?: ReactNode;
  /** The verdict the cards are tinted with: green after a right answer, red after a wrong one. */
  tone?: "success" | "danger";
  /** Prefix for the opened panels' ids (revealPanelId), so each header points at what it opened. */
  idBase?: string;
  hintMap?: ReadonlyMap<string, WordHint>;
  textSettings?: TextDisplaySettings;
  tags?: readonly string[];
}

/**
 * The "Closest answer" / "Textbook answer" / "Informal answer" reveals under
 * an answer's feedback (issue #167), each a full-width accordion stacked one
 * per row: its header opens the answer inside the same card, and a play
 * button beside the header plays that answer when it has a recording
 * (ledger register-answer-accordions). Free: revealing changes no XP,
 * attempt or schedule and sends nothing.
 */
export function AnswerReveals({
  reveals,
  open,
  onToggle,
  playerFor,
  closestBody,
  tone = "success",
  idBase: givenIdBase,
  hintMap = EMPTY_HINT_MAP,
  textSettings = PLAIN_TEXT,
  tags,
}: AnswerRevealsProps) {
  const ownIdBase = useId();
  const idBase = givenIdBase ?? ownIdBase;
  if (reveals.length === 0) return null;

  const answerLine = (text: string) => (
    <div className={styles.line} dir={displayDirection(text, textSettings.display)}>
      <SentenceRomanization text={text} authored={null} hintMap={hintMap} settings={textSettings} tags={tags} />
      <span className={styles.text}>
        <AnnotatedText text={text} hintMap={hintMap} settings={textSettings} tags={tags} />
      </span>
    </div>
  );

  return (
    <div className={`${styles.wrap} ${tone === "danger" ? styles.danger : styles.success}`}>
      {reveals.map((reveal) => {
        const Icon = ICON[reveal.kind];
        const expanded = open.has(reveal.kind);
        const id = revealPanelId(idBase, reveal.kind);
        const player = playerFor?.(reveal) ?? null;
        return (
          <div key={reveal.kind} className={styles.card} data-open={expanded}>
            <div className={styles.header}>
              <button
                type="button"
                className={styles.toggle}
                onClick={() => onToggle(reveal)}
                aria-label={revealActionLabel(reveal.kind, expanded)}
                aria-expanded={expanded}
                aria-controls={expanded ? id : undefined}
              >
                <Icon size="1.25em" />
                <span className={styles.label}>{reveal.label}</span>
                <ExpandMoreIcon size="1.5em" className={styles.chevron} />
              </button>
              {player && (
                <span className={styles.play}>
                  <PlayAudioButton status={player.status} onClick={player.play} onSlowClick={player.playSlow} />
                </span>
              )}
            </div>
            {expanded && (
              <section id={id} className={styles.body} aria-label={reveal.label}>
                {reveal.kind === "closest" && closestBody !== undefined ? closestBody : answerLine(reveal.text)}
              </section>
            )}
          </div>
        );
      })}
    </div>
  );
}
