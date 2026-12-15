import { describe, expect, it } from "vitest";
import { keepsVersionFile, skillRecordingPaths, themeLessonPaths, unitRecordingPaths, unitSkillPaths, voiceRecordingPaths } from "./offlineFiles";
import type { ExerciseArtifact, LexemeIndex, SkillArtifact } from "../types/content";

const exercise = (fields: Partial<ExerciseArtifact>): ExerciseArtifact => ({
  type: "translate",
  scriptMode: "native",
  prompt: "",
  tiles: null,
  answer: [],
  tags: [],
  ...fields,
} as ExerciseArtifact);

const skill = (exercises: ExerciseArtifact[], newLexemes: string[] = []): SkillArtifact =>
  ({ id: "s", title: "s", category: "standard", arc: null, newLexemes, exercises }) as SkillArtifact;

describe("offline files", () => {
  it("lists a unit's lessons, side versions included", () => {
    expect(unitSkillPaths({ positions: [{ skills: [{ id: "a", path: "units/u/skills/a.json" }, { id: "b", path: "units/u/skills/b.json" }] }, { skills: [{ id: "c", path: "units/u/skills/c.json" }] }] })).toEqual([
      "units/u/skills/a.json",
      "units/u/skills/b.json",
      "units/u/skills/c.json",
    ]);
  });

  it("collects every recording a lesson plays in the chosen voices only", () => {
    const lesson = skill([
      exercise({
        promptAudio: { v1: ["p1", "p1b"], v2: ["p2"] },
        answerAudio: { v1: ["a1"] },
        promptSlowAudio: { v1: "ps1", v2: "ps2" },
        answerSlowAudio: { v2: "as2" },
        answerVariantAudio: [{ v1: ["a1"] }, null, { v1: ["var1"], v2: ["var2"] }],
      }),
      exercise({ promptAudio: null }),
    ]);
    expect(skillRecordingPaths(lesson, ["v1"])).toEqual(["p1", "p1b", "a1", "ps1", "var1"]);
    expect(skillRecordingPaths(lesson, ["v2"]).sort()).toEqual(["as2", "p2", "ps2", "var2"]);
  });

  it("adds the word recordings of the lexemes a unit introduces, each recording once", () => {
    const lexemes = { salam: { audio: { v1: ["w1"] }, slowAudio: { v1: "ws1" } }, ab: { audio: { v2: ["w2"] } } } as unknown as LexemeIndex;
    const lessons = [skill([exercise({ promptAudio: { v1: ["p"] } })], ["salam", "unknown"]), skill([exercise({ promptAudio: { v1: ["p"] } })], ["ab"])];
    expect(unitRecordingPaths(lessons, lexemes, ["v1"])).toEqual(["p", "w1", "ws1"]);
    expect(unitRecordingPaths(lessons, undefined, ["v1"])).toEqual(["p"]);
  });

  it("takes a whole voice from audio.json, and has nothing to go on without its phrases", () => {
    const phrases = [
      { text: "a", voice: "v1", path: "x" },
      { text: "b", voice: "v2", path: "y" },
      { text: "c", voice: "v1", path: "x" },
    ];
    expect(voiceRecordingPaths({ phrases }, ["v1"])).toEqual(["x"]);
    expect(voiceRecordingPaths({}, ["v1"])).toBeNull();
  });

  it("finds the standalone theme lessons, not the journey's", () => {
    const themes = { themes: [{ lessons: [{ path: "lessons/a.json" }, { path: "units/u/skills/b.json" }] }, { lessons: [{ path: "lessons/a.json" }] }] };
    expect(themeLessonPaths(themes)).toEqual(["lessons/a.json"]);
  });

  it("keeps indexes and unit JSONs always, a unit's lessons only in the window, theme lessons only with the whole course", () => {
    const window = new Set(["u2"]);
    expect(keepsVersionFile("lexemes.json", window)).toBe(true);
    expect(keepsVersionFile("units/u1.json", window)).toBe(true);
    expect(keepsVersionFile("units/u1/skills/a.json", window)).toBe(false);
    expect(keepsVersionFile("units/u2/skills/a.json", window)).toBe(true);
    expect(keepsVersionFile("lessons/x.json", window)).toBe(false);
    expect(keepsVersionFile("units/u1/skills/a.json", null)).toBe(true);
    expect(keepsVersionFile("lessons/x.json", null)).toBe(true);
  });
});
