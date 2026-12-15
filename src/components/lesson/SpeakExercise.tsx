import { useState } from "react";
import { Button } from "../common/Button";
import { ExercisePrompt } from "./ExercisePrompt";
import { getLanguageInfo, isPersian } from "../../domain/language";
import { submittedSpelling } from "../../domain/persian/typedAnswer";
import type { ExerciseProps } from "./ExerciseRenderer";
import styles from "./Exercise.module.css";

/**
 * Stub. `speak` exercises need microphone capture + speech-to-text before
 * there's any `submittedText` to send — nothing in API_SPEC.md's read so far
 * specifies that pipeline (client-side ASR vs. a server endpoint), so this
 * renders the prompt and lets the learner type what they'd have said instead
 * of blocking the lesson on unbuilt infrastructure. Replace the input with
 * real audio capture once that pipeline is decided.
 */
export function SpeakExercise({ exercise, onSubmit, disabled, courseCode, autoplayAudio, hintMap, textSettings, advance }: ExerciseProps) {
  const [text, setText] = useState("");
  const [usedHint, setUsedHint] = useState(false);
  const languageInfo = getLanguageInfo(courseCode);
  const isNativeScript = exercise.scriptMode === "native";

  function submit() {
    // Typed for now, so tidied like any typed answer (TypeInExercise's submit).
    onSubmit(isPersian(courseCode) ? submittedSpelling(text, false) : text, { usedHint });
    setText("");
  }

  return (
    <div className={styles.wrap}>
      <ExercisePrompt
        text={exercise.prompt}
        audio={exercise.promptAudio}
        slowAudio={exercise.promptSlowAudio}
        speaker={exercise.speaker}
        tags={exercise.tags}
        promptHints={exercise.promptHints}
        onHintReveal={() => setUsedHint(true)}
        answered={advance != null}
        romanization={exercise.promptRomanization}
        courseCode={courseCode}
        autoplayAudio={autoplayAudio}
        hintMap={hintMap}
        textSettings={textSettings}
      />
      <p className={styles.note}>Speech capture isn't wired up yet — type what you'd say.</p>
      <input
        className={styles.input}
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={disabled}
        autoFocus
        dir={isNativeScript ? languageInfo?.direction : "ltr"}
        // Font-family only — see TypeInExercise's identical input for why
        // the font-size variable doesn't apply here too.
        style={isNativeScript && languageInfo ? { fontFamily: `var(--font-script-${languageInfo.language})` } : undefined}
      />
      {languageInfo && !isNativeScript && <p className={styles.note}>Type this one in Latin letters (romanized), not the native script.</p>}
      {advance ? (
        <Button onClick={advance.onAdvance}>{advance.label}</Button>
      ) : (
        <Button onClick={submit} disabled={disabled || text.trim().length === 0}>
          Submit
        </Button>
      )}
    </div>
  );
}
