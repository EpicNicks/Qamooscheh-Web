import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useBootstrap } from "../hooks/useBootstrap";
import { useLexemeIndex, useCourseVocabulary, useVerbIndex } from "../hooks/useCourseContent";
import { useStarredLexemes } from "../hooks/useStarredLexemes";
import { matchesVocabQuery, matchingAuxiliary, matchingInfinitives } from "../domain/vocabSearch";
import { getLanguageInfo } from "../domain/language";
import { baseVerbOf, baseVerbTags, isBaseVerb } from "../domain/baseVerb";
import { parseLexemeTag } from "../domain/lexemeTag";
import { lessonVocab, unitVocabTags, courseVocabTags } from "../domain/courseVocabulary";
import { SegmentedToggle } from "../components/common/SegmentedToggle";
import { VocabTermCard } from "../components/vocabulary/VocabTermCard";
import { DictionaryLookup } from "../components/vocabulary/DictionaryLookup";
import { VerbFormsModal } from "../components/lesson/VerbFormsModal";
import { WordFormsModal } from "../components/vocabulary/WordFormsModal";
import type { LexemeIndexEntry, VerbIndexEntry } from "../types/content";
import { Spinner } from "../components/common/Spinner";
import { ErrorBanner } from "../components/common/ErrorBanner";
import { Button } from "../components/common/Button";
import styles from "./VocabularyReviewPage.module.css";

type Scope = "lesson" | "unit" | "course" | "saved";

/**
 * Vocabulary at whichever scope the learner asks for — a single lesson, its
 * unit, or the whole course — all three derived from the SAME per-lesson
 * tag lists (domain/courseVocabulary.ts), never fetched or computed
 * separately, so unit/course vocabulary can't drift from what its lessons
 * actually contain. lexemes.json (useLexemeIndex) still supplies the
 * gloss/romanization for each tag; useCourseVocabulary only supplies which
 * tags belong to which lesson/unit, since the CDN's flat lexeme index
 * carries no such association at all.
 */
export function VocabularyReviewPage() {
  const { unitKey, skillKey } = useParams();
  const navigate = useNavigate();
  const bootstrap = useBootstrap();
  const course = bootstrap.data?.course ?? null;
  const lexemeIndex = useLexemeIndex(course);
  const vocabulary = useCourseVocabulary(course);
  const starred = useStarredLexemes(course?.code);
  const verbIndex = useVerbIndex(course).data;
  const language = getLanguageInfo(course?.code)?.language ?? null;
  const [verbForms, setVerbForms] = useState<{ entry: VerbIndexEntry; anchor: HTMLElement } | null>(null);
  const [wordForms, setWordForms] = useState<{ tag: string; entry: LexemeIndexEntry; anchor: HTMLElement } | null>(null);

  // The scope a given route arrives at (see App.tsx's three /vocabulary
  // entries). It's only the STARTING point — the toggle below is free to move
  // off it — but all three routes render this same element, so React keeps
  // the component mounted when the learner navigates from one to another and
  // the initial value has to be re-applied by hand when that happens.
  const routeScope: Scope = skillKey ? "lesson" : unitKey ? "unit" : "course";
  const routeKey = `${unitKey ?? ""}/${skillKey ?? ""}`;
  const [scope, setScope] = useState<Scope>(routeScope);
  const [query, setQuery] = useState("");
  // A plain state adjustment during render (this render's output is
  // discarded; React immediately re-renders with the new scope) rather than a
  // useEffect — the same pattern ProfilePage/SettingsPage use for their own
  // re-seeding, and there's no external system to synchronize with here.
  const [seededFor, setSeededFor] = useState(routeKey);
  if (seededFor !== routeKey) {
    setSeededFor(routeKey);
    setScope(routeScope);
  }

  if (bootstrap.isLoading || lexemeIndex.isLoading || vocabulary.isLoading) return <Spinner label="Loading vocabulary…" />;
  if (bootstrap.isError || lexemeIndex.isError || vocabulary.isError) {
    return <ErrorBanner message="Couldn't load vocabulary from the CDN." />;
  }

  const lesson = unitKey && skillKey ? lessonVocab(vocabulary.units, unitKey, skillKey) : null;

  const tags: string[] =
    scope === "saved"
      ? [...starred.tags]
      : scope === "lesson" && lesson
        ? lesson.tags
        : scope === "unit" && unitKey
          ? unitVocabTags(vocabulary.units, unitKey)
          : courseVocabTags(vocabulary.units);
  // Saved words of THIS course — the saved list spans every course.
  const savedHere = starred.tags.filter((tag) => lexemeIndex.data?.[tag] != null).length;

  const entries = tags
    .map((tag) => ({ tag, entry: lexemeIndex.data?.[tag] }))
    .filter((e): e is { tag: string; entry: NonNullable<typeof e.entry> } => e.entry != null);
  const searching = query.trim() !== "";
  const matched = searching ? entries.filter((e) => matchesVocabQuery(e.tag, e.entry, query, language)) : entries;
  // Outside Saved, a search also finds every verb in the course by its
  // infinitive, after the matching taught words, so any verb can be opened
  // for its forms.
  const addedVerbs =
    searching && scope !== "saved"
      ? matchingInfinitives(lexemeIndex.data, tags, query, language).map((tag) => ({ tag, entry: lexemeIndex.data![tag] }))
      : [];
  // Then words no exercise teaches (a synonym like درود), wherever verbs are added.
  const addedAuxiliary =
    searching && scope !== "saved"
      ? matchingAuxiliary(lexemeIndex.data, [...tags, ...addedVerbs.map((v) => v.tag)], query, language).map((tag) => ({
          tag,
          entry: lexemeIndex.data![tag],
        }))
      : [];
  const shown = [...matched, ...addedVerbs, ...addedAuxiliary];

  // An infinitive's forms in verbs.json, keyed by its written infinitive (its lemma, which publish sets to its own word).
  const verbEntryOf = (tag: string, entry: LexemeIndexEntry | undefined): VerbIndexEntry | null =>
    (entry && verbIndex?.[entry.lemma ?? parseLexemeTag(tag).surface]) || null;
  const openVerbForms = (verbEntry: VerbIndexEntry | null) =>
    verbEntry ? (anchor: HTMLElement) => setVerbForms({ entry: verbEntry, anchor }) : null;

  const byLemma = baseVerbTags(lexemeIndex.data);

  const unitTitle = vocabulary.units.find((u) => u.unitKey === unitKey)?.title;

  return (
    <div className={styles.wrap}>
      <div className={styles.header}>
        <h1 className={styles.title}>Vocabulary</h1>
        <Button variant="secondary" onClick={() => navigate("/path")}>
          Back to path
        </Button>
      </div>

      <SegmentedToggle
        options={[
          ...(lesson ? [{ value: "lesson" as const, label: lesson.title }] : []),
          ...(unitTitle ? [{ value: "unit" as const, label: unitTitle }] : []),
          { value: "course" as const, label: "Whole course" },
          { value: "saved" as const, label: "Saved" },
        ]}
        value={scope}
        onChange={setScope}
      />

      <div className={styles.search}>
        <input
          type="search"
          className={styles.searchInput}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search words, meanings, romanization…"
          aria-label="Search vocabulary"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
        />
        {searching && (
          <span className={styles.savedCount} role="status">
            {shown.length} of {entries.length}
          </span>
        )}
      </div>

      <div className={styles.savedBar}>
        <span className={styles.savedCount}>
          {savedHere} saved here
          {starred.limit != null && ` · ${starred.tags.length} / ${starred.limit} on your plan`}
        </span>
        <div className={styles.savedActions}>
          <Button variant="secondary" disabled={savedHere === 0} onClick={() => navigate("/flashcards")}>
            Flashcards
          </Button>
          <Button disabled={savedHere === 0} onClick={() => navigate("/saved-practice")}>
            Practise saved words
          </Button>
        </div>
      </div>
      {starred.limitMessage && <ErrorBanner message={starred.limitMessage} />}

      {shown.length === 0 && searching && scope === "course" ? (
        <>
          <p className={styles.missMessage}>Word not found in course.</p>
          <DictionaryLookup query={query} />
        </>
      ) : shown.length === 0 ? (
        <p>
          {searching
            ? `No words match “${query.trim()}”.`
            : scope === "saved"
              ? "No saved words yet. Tap ★ on a word to save it."
              : "Nothing here yet."}
        </p>
      ) : (
        <div className={styles.list}>
          {shown.map(({ tag, entry }) => {
            const baseTag = baseVerbOf(entry, byLemma);
            const baseEntry = baseTag ? lexemeIndex.data?.[baseTag] : undefined;
            return (
              <VocabTermCard
                key={tag}
                tag={tag}
                entry={entry}
                courseCode={course?.code}
                starred={starred.isStarred(tag)}
                onToggleStar={() => starred.toggle(tag)}
                baseVerb={
                  baseTag
                    ? {
                        tag: baseTag,
                        gloss: baseEntry?.gloss ?? null,
                        starred: starred.isStarred(baseTag),
                        onToggle: () => starred.toggle(baseTag),
                        onOpen: openVerbForms(verbEntryOf(baseTag, baseEntry)) ?? undefined,
                      }
                    : null
                }
                onOpenVerbForms={isBaseVerb(entry) ? openVerbForms(verbEntryOf(tag, entry)) : null}
                onOpenWordForms={entry.counterparts?.length ? (anchor) => setWordForms({ tag, entry, anchor }) : null}
              />
            );
          })}
        </div>
      )}
      {verbForms && (
        <VerbFormsModal
          entry={verbForms.entry}
          anchorEl={verbForms.anchor}
          onClose={() => {
            verbForms.anchor.focus({ preventScroll: true });
            setVerbForms(null);
          }}
          onPointerEnter={() => {}}
          onPointerLeave={() => {}}
        />
      )}
      {wordForms && (
        <WordFormsModal
          tag={wordForms.tag}
          entry={wordForms.entry}
          anchorEl={wordForms.anchor}
          onClose={() => {
            wordForms.anchor.focus({ preventScroll: true });
            setWordForms(null);
          }}
        />
      )}
    </div>
  );
}
