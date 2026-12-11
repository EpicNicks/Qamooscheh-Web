import { parseLexemeTag } from "./lexemeTag";
import { isBaseVerb } from "./baseVerb";
import type { LexemeIndex, LexemeIndexEntry } from "../types/content";

/**
 * Folds text for vocabulary search: case, Latin accents/macrons and Arabic
 * diacritics (harakat) are ignored, but Japanese dakuten/handakuten are kept
 * (か and が are different words), and the Arabic-keyboard yeh/kaf match their Persian
 * forms, so "cafe" finds "café" and a word typed without vowel marks still
 * finds its vowelled spelling.
 */
export function foldForSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/(?![゙゚])\p{M}/gu, "")
    .normalize("NFC")
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Rewrites folded Latin text so common ways of spelling Persian in Latin
 * letters meet the course's scheme (ledger vocab-search
 * search-romanization-variants): apostrophes are dropped, oo and ou become u,
 * q becomes gh and x becomes kh, so "doost" finds "dūst". Applied to a copy of
 * the query and of each romanization only; never to the search box itself.
 */
export function persianRomanizationVariant(folded: string): string {
  return folded
    .replace(/['’ʼʿ]/g, "")
    .replace(/o[ou]/g, "u")
    .replace(/q/g, "gh")
    .replace(/x/g, "kh");
}

/**
 * Whether a word matches [query] in its written form, gloss or romanization; a
 * blank query matches everything. On a Persian course ([language] "fa") the
 * romanization also matches common Latin spellings (persianRomanizationVariant).
 */
export function matchesVocabQuery(tag: string, entry: LexemeIndexEntry, query: string, language?: string | null): boolean {
  const needle = foldForSearch(query);
  if (needle === "") return true;
  // A word's other forms (counterparts, spellings, half-space variants) and its counterparts' romanizations find it too.
  const romanizations = [entry.romanization, ...(entry.counterparts ?? []).map((c) => c.romanization)].filter((r): r is string => !!r);
  if ([parseLexemeTag(tag).surface, entry.gloss, ...(entry.forms ?? []), ...romanizations].some((field) => foldForSearch(field).includes(needle))) return true;
  return language === "fa" && romanizations.some((r) => persianRomanizationVariant(foldForSearch(r)).includes(persianRomanizationVariant(needle)));
}

/** Verb forms an auxiliary word may be but search leaves out: their base verb is listed instead. */
const INFLECTED_VERB_FORMS = new Set(["conjugated", "copula", "aux"]);

/**
 * The course's auxiliary words (taught by no exercise: a synonym like درود)
 * that match [query] and aren't in [excludedTags], in index order (ledger
 * lexeme-auxiliary search-adds-auxiliary). Conjugated, copula and aux verb
 * forms are left out. A blank query adds nothing.
 */
export function matchingAuxiliary(
  lexemeIndex: LexemeIndex | null | undefined,
  excludedTags: readonly string[],
  query: string,
  language?: string | null,
): string[] {
  if (!lexemeIndex || foldForSearch(query) === "") return [];
  const excluded = new Set(excludedTags);
  return Object.entries(lexemeIndex)
    .filter(([tag, entry]) =>
      entry.auxiliary === true && !excluded.has(tag) && !INFLECTED_VERB_FORMS.has(entry.verbForm ?? "") && matchesVocabQuery(tag, entry, query, language))
    .map(([tag]) => tag);
}

/**
 * The course's verb infinitives that match [query] and aren't already in
 * [taughtTags], in index order: a search also finds verbs the learner hasn't
 * met as taught words, so they can be opened for their forms. A blank query
 * adds nothing.
 */
export function matchingInfinitives(
  lexemeIndex: LexemeIndex | null | undefined,
  taughtTags: readonly string[],
  query: string,
  language?: string | null,
): string[] {
  if (!lexemeIndex || foldForSearch(query) === "") return [];
  const taught = new Set(taughtTags);
  return Object.entries(lexemeIndex)
    .filter(([tag, entry]) => isBaseVerb(entry) && !taught.has(tag) && matchesVocabQuery(tag, entry, query, language))
    .map(([tag]) => tag);
}
