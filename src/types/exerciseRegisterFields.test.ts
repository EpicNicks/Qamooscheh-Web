import { describe, expect, it } from "vitest";
import type { ExerciseArtifact } from "./content";

type Fields = Pick<
  ExerciseArtifact,
  "promptRegister" | "answerRegisters" | "textbookAnswerIndex" | "textbookAnswer" | "informalAnswerIndex" | "informalAnswer"
>;

describe("register fields on an exercise artifact", () => {
  it("reads every field when present", () => {
    const e = JSON.parse(
      `{"promptRegister":"informal","answerRegisters":["formal",null,"informal"],"textbookAnswerIndex":0,"textbookAnswer":"a","informalAnswerIndex":2,"informalAnswer":"c"}`,
    ) as Fields;
    expect(e.promptRegister).toBe("informal");
    expect(e.answerRegisters).toEqual(["formal", null, "informal"]);
    expect(e.textbookAnswerIndex).toBe(0);
    expect(e.textbookAnswer).toBe("a");
    expect(e.informalAnswerIndex).toBe(2);
    expect(e.informalAnswer).toBe("c");
  });

  it("leaves every field undefined for an older artifact", () => {
    const e = JSON.parse(`{}`) as Fields;
    expect(e.promptRegister ?? null).toBeNull();
    expect(e.answerRegisters ?? null).toBeNull();
    expect(e.textbookAnswer ?? null).toBeNull();
    expect(e.informalAnswerIndex ?? null).toBeNull();
  });
});
