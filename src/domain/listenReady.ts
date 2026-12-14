// The ready screen a listening question opens on (features.yaml's
// listening-ready-screen, Qamooscheh-Android#171): "Question X" and one play
// button, which is the question's first play. Nothing to answer until it's
// pressed, so the last answer's clip can't be mistaken for this question.

/** The line under the ready button. A practice round or a checkpoint pays no XP, so it doesn't mention any. */
export function listenReadyCaption(paysXp: boolean): string {
  return paysXp ? "Tap to listen. Your first play is worth the most XP." : "Tap to listen.";
}

/** Whether a key press anywhere on the ready screen should start the play: Enter or Space, unmodified. */
export function startsListenReady(key: string, modified: boolean): boolean {
  return !modified && (key === "Enter" || key === " ");
}
