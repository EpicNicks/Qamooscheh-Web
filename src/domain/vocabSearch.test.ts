import { describe, expect, it } from "vitest";
import { foldForSearch, matchesVocabQuery, matchingAuxiliary, matchingInfinitives, persianRomanizationVariant } from "./vocabSearch";
import type { LexemeIndex, LexemeIndexEntry } from "../types/content";

const entry = (gloss: string, romanization: string | null = null) => ({ gloss, romanization }) as LexemeIndexEntry;

describe("foldForSearch", () => {
  it("ignores case, accents and Arabic diacritics", () => {
    expect(foldForSearch("  Café ")).toBe("cafe");
    expect(foldForSearch("کِتاب")).toBe("کتاب");
  });

  it("keeps Japanese dakuten, so か and が stay different", () => {
    expect(foldForSearch("が")).not.toBe(foldForSearch("か"));
    expect(matchesVocabQuery("がくせい", entry("student"), "か")).toBe(false);
    expect(matchesVocabQuery("がくせい", entry("student"), "がく")).toBe(true);
  });

  it("unifies Arabic yeh and kaf with the Persian forms", () => {
    expect(foldForSearch("كيف")).toBe(foldForSearch("کیف"));
  });
});

describe("matchesVocabQuery", () => {
  const book = entry("book", "ketâb");

  it("matches everything for a blank query", () => {
    expect(matchesVocabQuery("کتاب", book, "   ")).toBe(true);
  });

  it("matches the surface, gloss or romanization by substring", () => {
    expect(matchesVocabQuery("کتاب", book, "تاب")).toBe(true);
    expect(matchesVocabQuery("کتاب", book, "BOO")).toBe(true);
    expect(matchesVocabQuery("کتاب", book, "ket")).toBe(true);
  });

  it("rejects words that match none of them", () => {
    expect(matchesVocabQuery("کتاب", book, "water")).toBe(false);
    expect(matchesVocabQuery("کتاب", entry("book"), "ket")).toBe(false);
  });
});

describe("Persian romanization variants", () => {
  const friend = entry("friend", "dūst");

  it("rewrites common Latin spellings of Persian to the course's scheme", () => {
    expect(persianRomanizationVariant("doost")).toBe("dust");
    expect(persianRomanizationVariant("doust")).toBe("dust");
    expect(persianRomanizationVariant("qabl")).toBe("ghabl");
    expect(persianRomanizationVariant("xub")).toBe("khub");
    expect(persianRomanizationVariant("ba'd")).toBe("bad");
  });

  it("finds a word typed the common way on a Persian course", () => {
    expect(matchesVocabQuery("دوست", friend, "doost", "fa")).toBe(true);
    expect(matchesVocabQuery("دوست", friend, "doust", "fa")).toBe(true);
    expect(matchesVocabQuery("قبل", entry("before", "ghabl"), "qabl", "fa")).toBe(true);
    expect(matchesVocabQuery("حق", entry("right", "haqq"), "hagh", "fa")).toBe(true);
    expect(matchesVocabQuery("خوب", entry("good", "khūb"), "xub", "fa")).toBe(true);
    expect(matchesVocabQuery("بعد", entry("after", "ba'd"), "bad", "fa")).toBe(true);
  });

  it("keeps every plain match", () => {
    expect(matchesVocabQuery("دوست", friend, "dust", "fa")).toBe(true);
    expect(matchesVocabQuery("حق", entry("right", "haqq"), "haqq", "fa")).toBe(true);
  });

  it("leaves the gloss, other courses and doubled long vowels alone", () => {
    expect(matchesVocabQuery("غذا", entry("food", "ghazā"), "fud", "fa")).toBe(false);
    expect(matchesVocabQuery("دوست", friend, "doost")).toBe(false);
    expect(matchesVocabQuery("さようなら", entry("goodbye", "sayounara"), "sayunara", "ja")).toBe(false);
    expect(matchesVocabQuery("سلام", entry("hello", "salām"), "salaam", "fa")).toBe(false);
  });
});

describe("matchingInfinitives", () => {
  const index = {
    خریدن: { gloss: "to buy", romanization: "kharidan", verbForm: "infinitive", lemma: "خریدن" },
    می‌خرم: { gloss: "I buy", romanization: "mi-kharam", verbForm: "conjugated", lemma: "خریدن" },
    رفتن: { gloss: "to go", romanization: "raftan", verbForm: "infinitive", lemma: "رفتن" },
    کتاب: { gloss: "book", romanization: "ketâb" },
  } as unknown as LexemeIndex;

  it("adds nothing for a blank query", () => {
    expect(matchingInfinitives(index, [], "  ")).toEqual([]);
  });

  it("finds infinitives by written form, gloss or romanization, and nothing else", () => {
    expect(matchingInfinitives(index, [], "to ")).toEqual(["خریدن", "رفتن"]);
    expect(matchingInfinitives(index, [], "khar")).toEqual(["خریدن"]);
    expect(matchingInfinitives(index, [], "رفت")).toEqual(["رفتن"]);
    expect(matchingInfinitives(index, [], "book")).toEqual([]);
  });

  it("skips infinitives that are already taught words", () => {
    expect(matchingInfinitives(index, ["خریدن"], "to ")).toEqual(["رفتن"]);
  });
});

describe("forms and counterparts in search", () => {
  const gran = {
    gloss: "expensive",
    romanization: "gerān",
    forms: ["گرون"],
    counterparts: [{ form: "گرون", register: "spoken", romanization: "gerūn" }],
  } as LexemeIndexEntry;

  it("finds a word by another of its forms or a counterpart's romanization", () => {
    expect(matchesVocabQuery("گران<adj>", gran, "گرون")).toBe(true);
    expect(matchesVocabQuery("گران<adj>", gran, "gerūn")).toBe(true);
    expect(matchesVocabQuery("گران<adj>", gran, "geroon", "fa")).toBe(true);
    expect(matchesVocabQuery("گران<adj>", gran, "ارزون")).toBe(false);
  });
});

describe("matchingAuxiliary", () => {
  const index = {
    "درود<interj>": { gloss: "hello (formal)", romanization: "dorūd", auxiliary: true },
    "سلام<interj>": { gloss: "hello", romanization: "salām", auxiliary: false },
    "خریدن<v>": { gloss: "to buy", romanization: "kharīdan", verbForm: "infinitive", auxiliary: true },
    "می‌پزی<v><spoken>": { gloss: "you cook", romanization: "mīpazī", verbForm: "conjugated", auxiliary: true },
    "هستن<v><spoken>": { gloss: "they are", romanization: "hastan", verbForm: "copula", auxiliary: true },
  } as unknown as LexemeIndex;

  it("adds matching auxiliary words but not taught words or inflected verb forms", () => {
    expect(matchingAuxiliary(index, [], "hello")).toEqual(["درود<interj>"]);
    expect(matchingAuxiliary(index, [], "you cook")).toEqual([]);
    expect(matchingAuxiliary(index, [], "they are")).toEqual([]);
    expect(matchingAuxiliary(index, [], "  ")).toEqual([]);
  });

  it("skips words already listed, such as an added infinitive", () => {
    expect(matchingAuxiliary(index, [], "to buy")).toEqual(["خریدن<v>"]);
    expect(matchingAuxiliary(index, ["خریدن<v>"], "to buy")).toEqual([]);
  });
});
