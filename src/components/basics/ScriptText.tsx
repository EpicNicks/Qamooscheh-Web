import { usePhraseAudio } from "../../hooks/usePhraseAudio";
import { useRecordings } from "../../hooks/useRecordings";
import { splitHighlight } from "../../domain/basics";
import type { AudioMap } from "../../types/content";
import { DirectionalText } from "../common/DirectionalText";
import { PlayAudioButton } from "../lesson/PlayAudioButton";
import styles from "./Basics.module.css";

/**
 * A piece of script exactly as published, vowel marks and all: unlike every
 * other lesson text it ignores the "Show vowel marks" setting, since the marks
 * are what is being taught. The highlighted part is only recoloured, so its
 * letters stay joined. `className` goes on a wrapper because DirectionalText
 * sets its own font size, the learner's chosen percentage of its parent's.
 */
export function ScriptText({ courseCode, show, highlight, className }: { courseCode: string | null; show: string; highlight?: string; className?: string }) {
  const parts = splitHighlight(show, highlight);
  return (
    <span className={className}>
      <DirectionalText courseCode={courseCode}>
        {parts ? (
          <>
            {parts[0]}
            <span className={styles.highlight}>{parts[1]}</span>
            {parts[2]}
          </>
        ) : (
          show
        )}
      </DirectionalText>
    </span>
  );
}

/** Plays a Basics recording. Nothing at all when it isn't recorded yet. */
export function BasicsPlayButton({ text, audio }: { text: string; audio?: AudioMap }) {
  const { phraseUrls } = useRecordings(null);
  const urls = phraseUrls(audio);
  const player = usePhraseAudio({ text, audioUrls: urls });
  return urls.length > 0 ? <PlayAudioButton status={player.status} onClick={player.play} /> : null;
}
