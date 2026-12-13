import { describe, expect, it } from "vitest";
import { answerRegisterLabel, answerReveals, answersInCourseLanguage, closestAnswer, closestRevealList, revealActionLabel, revealAudio } from "./answerReveals";
import type { ExerciseArtifact } from "../types/content";

const a0 = { setareh: ["a0.mp3"] };
const a1 = { setareh: ["a1.mp3"] };
const a2 = { setareh: ["a2.mp3"], hooman: ["h2.mp3"] };

type Fixture = Parameters<typeof answerReveals>[0];

/** A type-in exercise as published before issue #167: no register fields at all. */
const unclassified: Fixture = {
  type: "type_in",
  tiles: null,
  answer: ["من کتاب دارم", "کتاب دارم", "یه کتاب دارم"],
  alternativeAnswers: null,
};

/** The same exercise once classified: 0 formal, 1 literal, 2 informal. */
const classified: Fixture & Pick<ExerciseArtifact, "answerRegisters"> = {
  ...unclassified,
  answerRegisters: ["formal", "literal", "informal"],
  textbookAnswerIndex: 0,
  textbookAnswer: "من کتاب دارم",
  informalAnswerIndex: 2,
  informalAnswer: "یه کتاب دارم",
  answerAudio: a0,
  answerVariantAudio: [a0, a1, a2],
};

const kinds = (reveals: ReturnType<typeof answerReveals>) => reveals.map((reveal) => reveal.kind);

describe("answerReveals", () => {
  it("shows nothing after a right answer to unclassified content", () => {
    expect(answerReveals(unclassified, true, "من کتاب دارم", null)).toEqual([]);
  });

  it("treats null register fields the same as missing ones", () => {
    const nulls = { ...unclassified, textbookAnswer: null, textbookAnswerIndex: null, informalAnswer: null, informalAnswerIndex: null };
    expect(answerReveals(nulls, true, "x", null)).toEqual([]);
    expect(kinds(answerReveals(nulls, false, "x", null))).toEqual(["closest"]);
  });

  it("shows only Closest after a wrong answer to unclassified content", () => {
    expect(kinds(answerReveals(unclassified, false, "کتاب", null))).toEqual(["closest"]);
  });

  it("shows Textbook and Informal after a right answer in neither register, with their variant indexes", () => {
    expect(answerReveals(classified, true, "کتاب دارم", null)).toEqual([
      { kind: "textbook", label: "Textbook answer", index: 0, text: "من کتاب دارم" },
      { kind: "informal", label: "Informal answer", index: 2, text: "یه کتاب دارم" },
    ]);
  });

  it("leaves out the register answer a right answer is, which the label names instead", () => {
    expect(kinds(answerReveals(classified, true, "من کتاب دارم", null))).toEqual(["informal"]);
    expect(kinds(answerReveals(classified, true, "یه کتاب دارم", null))).toEqual(["textbook"]);
    expect(answerRegisterLabel(classified, true, "من کتاب دارم")).toBe("Textbook");
    expect(answerRegisterLabel(classified, true, "یه کتاب دارم")).toBe("Informal");
    expect(answerRegisterLabel(classified, true, "کتاب دارم")).toBe("Literal");
  });

  it("has no register label after a wrong answer or for unclassified content", () => {
    expect(answerRegisterLabel(classified, false, "من کتاب دارم")).toBeNull();
    expect(answerRegisterLabel(unclassified, true, "من کتاب دارم")).toBeNull();
  });

  it("says nothing about an English answer's register", () => {
    const english = { ...classified, answer: ["I have a book", "I've got a book", "I have book"], textbookAnswer: "I have a book", informalAnswer: "I've got a book" };
    expect(answersInCourseLanguage(english, "fa")).toBe(false);
    expect(answersInCourseLanguage(classified, "fa")).toBe(true);
    expect(answerReveals(english, true, "I have a book", null, false)).toEqual([]);
    expect(kinds(answerReveals(english, false, "x", null, false))).toEqual(["closest"]);
    expect(answerRegisterLabel(english, true, "I have a book", false)).toBeNull();
  });

  it("puts Closest first after a wrong answer, then Textbook and Informal", () => {
    expect(kinds(answerReveals(classified, false, "کتاب", null))).toEqual(["closest", "textbook", "informal"]);
  });

  it("shows each register button on its own", () => {
    const formalOnly = { ...classified, informalAnswer: null, informalAnswerIndex: null };
    expect(kinds(answerReveals(formalOnly, false, "x", null))).toEqual(["closest", "textbook"]);
    const informalOnly = { ...classified, textbookAnswer: null, textbookAnswerIndex: null };
    expect(kinds(answerReveals(informalOnly, false, "x", null))).toEqual(["closest", "informal"]);
  });

  it("keeps a register answer whose index is missing, with no index to play", () => {
    const noIndex = { ...unclassified, textbookAnswer: "من کتاب دارم" };
    expect(answerReveals(noIndex, true, "کتاب دارم", null)).toEqual([{ kind: "textbook", label: "Textbook answer", index: null, text: "من کتاب دارم" }]);
    // Without an index, the text says whether it is the answer given.
    expect(answerReveals(noIndex, true, "من کتاب دارم", null)).toEqual([]);
  });
});

describe("closestAnswer", () => {
  it("prefers the grader's closest answer", () => {
    expect(closestAnswer(unclassified, "x", { index: 2, text: "یه کتاب دارم" })).toEqual({ index: 2, text: "یه کتاب دارم" });
  });

  it("falls back to the client's closest-first pick when the grader gave none", () => {
    expect(closestAnswer(unclassified, "کتاب دارم", null)).toEqual({ index: 1, text: "کتاب دارم" });
    expect(closestAnswer(unclassified, "کتاب دارم", undefined)).toEqual({ index: 1, text: "کتاب دارم" });
  });

  it("falls back to the first accepted answer with nothing submitted", () => {
    expect(closestAnswer(unclassified, "", null)).toEqual({ index: 0, text: "من کتاب دارم" });
    expect(closestAnswer(unclassified, undefined, null)).toEqual({ index: 0, text: "من کتاب دارم" });
  });

  it("indexes a word bank's alternative orders after the main one, tiles joined", () => {
    const bank: Fixture = { type: "word_bank", tiles: ["a", "b", "c"], answer: ["a", "b"], alternativeAnswers: [["b", "a"]] };
    expect(closestAnswer(bank, "b a", null)).toEqual({ index: 1, text: "b a" });
  });

  it("is what the Closest reveal shows", () => {
    expect(answerReveals(unclassified, false, "x", { index: 1, text: "کتاب دارم" })[0]).toEqual({
      kind: "closest",
      label: "Closest answer",
      index: 1,
      text: "کتاب دارم",
    });
  });
});

describe("revealAudio", () => {
  it("plays the revealed variant's own recording", () => {
    expect(revealAudio(classified, 2)).toBe(a2);
    expect(revealAudio(classified, 1)).toBe(a1);
  });

  it("plays answerAudio for variant 0 when answerVariantAudio is missing", () => {
    expect(revealAudio({ answerAudio: a0 }, 0)).toBe(a0);
  });

  it("never plays another variant's recording in its place", () => {
    expect(revealAudio({ answerAudio: a0 }, 2)).toBeNull();
    expect(revealAudio({ answerAudio: a0, answerVariantAudio: [a0, null, { setareh: [] }] }, 1)).toBeNull();
    expect(revealAudio({ answerAudio: a0, answerVariantAudio: [a0, null, { setareh: [] }] }, 2)).toBeNull();
  });

  it("plays nothing without an index", () => {
    expect(revealAudio(classified, null)).toBeNull();
    expect(revealAudio(classified, -1)).toBeNull();
  });
});

describe("closestRevealList", () => {
  it("leads with the grader's closest answer, then every other accepted answer once", () => {
    expect(closestRevealList(unclassified, "", { index: 2, text: "یه کتاب دارم" })).toEqual(["یه کتاب دارم", "من کتاب دارم", "کتاب دارم"]);
  });

  it("is the client's closest-first list without the grader's pick", () => {
    expect(closestRevealList(unclassified, "کتاب دارم", null)).toEqual(["کتاب دارم", "من کتاب دارم", "یه کتاب دارم"]);
    expect(closestRevealList(unclassified, undefined, null)).toEqual(["من کتاب دارم", "کتاب دارم", "یه کتاب دارم"]);
  });

  it("leads its first line with what the Closest reveal names", () => {
    for (const grader of [null, { index: 1, text: "کتاب دارم" }]) {
      expect(closestRevealList(unclassified, "یه", grader)[0]).toBe(closestAnswer(unclassified, "یه", grader).text);
    }
  });

  it("joins a word bank's orders, the grader's first", () => {
    const bank: Fixture = { type: "word_bank", tiles: ["a", "b", "c"], answer: ["a", "b"], alternativeAnswers: [["b", "a"]] };
    expect(closestRevealList(bank, "c", { index: 1, text: "b a" })).toEqual(["b a", "a b"]);
  });
});

describe("revealActionLabel", () => {
  it("says what tapping does", () => {
    expect(revealActionLabel("closest", false)).toBe("Show the closest answer");
    expect(revealActionLabel("closest", true)).toBe("Hide the closest answer");
    expect(revealActionLabel("textbook", false)).toBe("Show the textbook answer");
    expect(revealActionLabel("informal", true)).toBe("Hide the informal answer");
  });
});
