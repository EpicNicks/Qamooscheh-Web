// Location state from a Parsle quit partway to the Journey, which may offer Journey Basics.
export function quitLessonState(skillKey: string) {
  return { quitLesson: skillKey };
}

export function quitLessonOf(state: unknown): string | null {
  return typeof state === "object" && state !== null && "quitLesson" in state && typeof state.quitLesson === "string" ? state.quitLesson : null;
}
