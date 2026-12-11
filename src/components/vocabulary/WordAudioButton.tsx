import { usePhraseAudio } from "../../hooks/usePhraseAudio";
import { useRecordings } from "../../hooks/useRecordings";
import { PlayAudioButton } from "../lesson/PlayAudioButton";
import type { AudioMap } from "../../types/content";

interface WordAudioButtonProps {
  /** The word as written. */
  surface: string;
  /** The lexeme's own recordings (LexemeIndexEntry.audio). */
  audio: AudioMap | null | undefined;
}

/**
 * Says one vocabulary word: its recording, in the next voice that recorded it
 * when the chosen one didn't. Renders nothing for a word no voice recorded,
 * rather than a button that does nothing (there is no text-to-speech).
 */
export function WordAudioButton({ surface, audio }: WordAudioButtonProps) {
  const audioUrls = useRecordings().phraseUrls(audio);
  const playback = usePhraseAudio({ text: surface, audioUrls });

  if (audioUrls.length === 0) return null;
  return <PlayAudioButton status={playback.status} onClick={playback.play} />;
}
