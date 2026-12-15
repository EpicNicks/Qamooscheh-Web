// CDN content-artifact hooks (api/content.ts), layered with react-query for
// caching — content is immutable per course version, so these cache
// essentially forever within a session.
import { useMemo } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { getAudioIndex, getCourseManifest, getLexemeIndex, getSkillArtifact, getThemeIndex, getUnitArtifact, getVerbIndex } from "../api/content";
import { computePathProgress, splitUnitPositions, type PathSkillInput, type PathUnit, type PositionKey } from "../domain/pathProgress";
import type { UnitVocab } from "../domain/courseVocabulary";
import { refKey } from "../domain/skillRefKey";
import { stowedRefs } from "../domain/stowage";
import { useBootstrap } from "./useBootstrap";
import { useCompletedLessons } from "./useCompletedLessons";
import type { CourseRef, SkillRef } from "../types/api";
import type { CourseManifest, ManifestRef, SkillArtifact, ThemeIndexArtifact, UnitArtifact } from "../types/content";

export { refKey };

export function useCourseManifest(course: CourseRef | null | undefined) {
  return useQuery({
    queryKey: ["content", "manifest", course?.code, course?.version],
    queryFn: () => getCourseManifest(course!.code, course!.version, course!.manifestSha256),
    enabled: course != null,
    staleTime: Infinity,
  });
}

/**
 * The flat tag -> gloss/romanization map (lexemes.json), fetched once per
 * course version. What powers the "hover a word to see its meaning" feature
 * Qamooscheh.Content's README calls out as this index's whole purpose.
 */
export function useLexemeIndex(course: CourseRef | null | undefined) {
  const manifestQuery = useCourseManifest(course);
  return useQuery({
    queryKey: ["content", "lexemes", course?.code, course?.version],
    queryFn: () => getLexemeIndex(course!.code, course!.version, manifestQuery.data!.lexemeIndexPath),
    enabled: course != null && manifestQuery.data != null,
    staleTime: Infinity,
  });
}

/**
 * The verb index (verbs.json: infinitive -> conjugation tables), fetched once
 * per course version and only when `enabled` — most screens never show a verb.
 * A manifest published before verb forms has no path, and reads as no verbs.
 */
export function useVerbIndex(course: CourseRef | null | undefined, enabled = true) {
  const manifestQuery = useCourseManifest(course);
  const verbIndexPath = manifestQuery.data?.verbIndexPath;
  return useQuery({
    queryKey: ["content", "verbs", course?.code, course?.version],
    queryFn: () => getVerbIndex(course!.code, course!.version, verbIndexPath!),
    enabled: enabled && course != null && verbIndexPath != null,
    staleTime: Infinity,
  });
}

/**
 * The theme-browsing catalog (themes.json), fetched once per course version —
 * powers /themes, /themes/:themeId, and the "Deep Dive" bridge from a
 * Journey lesson's recap. Every `ThemeLessonRef.path` inside it points
 * straight at that lesson's SkillArtifact (journey or standalone alike), so
 * this is also the sole path index for deep-dive content fetches — see
 * useSkillArtifactsForLessonRefs below.
 *
 * `manifest.themeIndexPath` is only present on a manifest the publisher
 * wrote after the theme-lessons feature landed — a course version published
 * before that has no such field (`undefined`, not an empty string), so
 * guarding on it stops this from building a nonsense `.../undefined` CDN URL
 * against a stale manifest. Callers see this exactly like "no themes yet"
 * (an unset query, `data: undefined`) rather than an error.
 */
export function useThemeIndex(course: CourseRef | null | undefined) {
  const manifestQuery = useCourseManifest(course);
  const themeIndexPath = manifestQuery.data?.themeIndexPath;
  return useQuery({
    queryKey: ["content", "themes", course?.code, course?.version],
    queryFn: () => getThemeIndex(course!.code, course!.version, themeIndexPath!),
    enabled: course != null && themeIndexPath != null,
    staleTime: Infinity,
  });
}

/**
 * audio.json — the course's voices (the first is the default) and its cast of
 * story speakers. Unset (`data: undefined`, not an error) on a manifest
 * published before recordings were, the same way useThemeIndex treats a
 * missing themeIndexPath; domain/recordings.ts then just has no default voice.
 */
export function useAudioIndex(course: CourseRef | null | undefined) {
  const manifestQuery = useCourseManifest(course);
  const audioIndexPath = manifestQuery.data?.audioIndexPath;
  return useQuery({
    queryKey: ["content", "audio", course?.code, course?.version],
    queryFn: () => getAudioIndex(course!.code, course!.version, audioIndexPath!),
    enabled: course != null && audioIndexPath != null,
    staleTime: Infinity,
  });
}

export function useUnitArtifact(course: CourseRef | null | undefined, unitRef: ManifestRef | null | undefined) {
  return useQuery({
    queryKey: ["content", "unit", course?.code, course?.version, unitRef?.id],
    queryFn: () => getUnitArtifact(course!.code, course!.version, unitRef!.path),
    enabled: course != null && unitRef != null,
    staleTime: Infinity,
  });
}

export function useSkillArtifact(course: CourseRef | null | undefined, skillRef: ManifestRef | null | undefined) {
  return useQuery({
    queryKey: ["content", "skill", course?.code, course?.version, skillRef?.id],
    queryFn: () => getSkillArtifact(course!.code, course!.version, skillRef!.path),
    enabled: course != null && skillRef != null,
    staleTime: Infinity,
  });
}

/** Fetches every unit artifact the manifest lists, in parallel. */
export function useAllUnitArtifacts(course: CourseRef | null | undefined, manifest: CourseManifest | undefined) {
  const results = useQueries({
    queries: (manifest?.units ?? []).map((unitRef) => ({
      queryKey: ["content", "unit", course?.code, course?.version, unitRef.id],
      queryFn: () => getUnitArtifact(course!.code, course!.version, unitRef.path),
      enabled: course != null,
      staleTime: Infinity,
    })),
  });

  return {
    units: results.map((r) => r.data).filter((u): u is UnitArtifact => u != null),
    isLoading: results.some((r) => r.isLoading),
    isError: results.some((r) => r.isError),
  };
}

/**
 * Resolves a `RollForwardPositionRef`-shaped `{unitKey, skillKey}` to human
 * titles against a specific course version. Api's roll-forward-preview
 * response never carries titles itself (no title column in its schema —
 * see types/api.ts's `RollForwardPreviewResponse`), only the CDN content
 * artifacts do, so the roll-forward confirmation dialog resolves them here
 * the same way the rest of this file resolves a manifest ref to an artifact.
 *
 * Returns `undefined` both while still loading AND when `position` itself is
 * null/undefined — callers that need to tell those apart (e.g. to render "no
 * cursor yet" instead of a spinner) branch on `position` themselves first.
 */
export function useRollForwardPositionTitle(
  course: CourseRef | null | undefined,
  position: { unitKey: string; skillKey: string } | null | undefined,
): { unitTitle: string; skillTitle: string } | undefined {
  const manifestQuery = useCourseManifest(course);
  const unitRef = manifestQuery.data?.units.find((u) => u.id === position?.unitKey) ?? null;
  const unitQuery = useUnitArtifact(course, unitRef);
  const skillRef = unitQuery.data?.positions.flatMap((p) => p.skills).find((s) => s.id === position?.skillKey) ?? null;
  const skillQuery = useSkillArtifact(course, skillRef);

  if (position == null || unitQuery.data == null || skillQuery.data == null) return undefined;
  return { unitTitle: unitQuery.data.title, skillTitle: skillQuery.data.title };
}

/**
 * The course's whole content tree, in two CDN fetch stages: every unit
 * artifact the manifest lists (for position ordering + refs), then every
 * skill artifact those units point at (for title/category/arc/exercises — a
 * UnitArtifact's positions hold only {id, path} pointers, per
 * types/content.ts).
 *
 * Shared by useCoursePath and useCourseVocabulary, which want the same two
 * stages and diverge only in what they compute from them. Both used to run
 * this fetch themselves under identical query keys, so they already shared
 * react-query's cache entries; hoisting it here just stops the code being
 * written twice.
 *
 * `skillKeys` is the `${unitKey}/${skillKey}` list in content order — the
 * keys of `skillsByUnitAndKey`, kept as an array because it's also the
 * loaded-content signature useCoursePath memoizes on (and, unlike the map's
 * key set, it doesn't collapse a ref repeated within a unit).
 */
export function useAllSkillArtifacts(course: CourseRef | null | undefined): {
  manifestOrderedUnits: UnitArtifact[];
  skillsByUnitAndKey: Map<string, SkillArtifact>;
  skillKeys: string[];
  skillsReady: boolean;
  /** Units with a lesson that couldn't be read: offline, outside what this device downloaded (lib/offlineDownload.ts). */
  unavailableUnitKeys: Set<string>;
  isLoading: boolean;
  isError: boolean;
} {
  const manifestQuery = useCourseManifest(course);
  const { units, isLoading: unitsLoading, isError: unitsError } = useAllUnitArtifacts(course, manifestQuery.data);

  const manifestOrderedUnits =
    manifestQuery.data?.units
      .map((ref) => units.find((u) => u.id === ref.id))
      .filter((u): u is UnitArtifact => u != null) ?? [];

  const unitsReady = manifestOrderedUnits.length === (manifestQuery.data?.units.length ?? -1);

  const allSkillRefs = unitsReady
    ? manifestOrderedUnits.flatMap((unit) =>
        unit.positions.flatMap((pos) => pos.skills.map((ref) => ({ unitKey: unit.id, ref }))),
      )
    : [];

  const skillResults = useQueries({
    queries: allSkillRefs.map(({ ref }) => ({
      queryKey: ["content", "skill", course?.code, course?.version, ref.id],
      queryFn: () => getSkillArtifact(course!.code, course!.version, ref.path),
      enabled: course != null && unitsReady,
      staleTime: Infinity,
    })),
  });

  const skillsByUnitAndKey = new Map<string, SkillArtifact>();
  // A lesson that failed, or is waiting for a connection to retry, leaves its
  // unit drawn as a header only rather than failing the whole path: offline,
  // only the units this device downloaded can open.
  const unavailableUnitKeys = new Set<string>();
  allSkillRefs.forEach(({ unitKey, ref }, i) => {
    const result = skillResults[i];
    if (result?.data) skillsByUnitAndKey.set(`${unitKey}/${ref.id}`, result.data);
    else if (result?.isError || result?.fetchStatus === "paused") unavailableUnitKeys.add(unitKey);
  });
  const settled = skillResults.every((r) => r.data != null || r.isError || r.fetchStatus === "paused");

  return {
    manifestOrderedUnits,
    skillsByUnitAndKey,
    // The unavailable units are part of the signature, so the path is redrawn when they come back.
    skillKeys: [...allSkillRefs.map(({ unitKey, ref }) => `${unitKey}/${ref.id}`), ...[...unavailableUnitKeys].map((key) => `!${key}`)],
    skillsReady: allSkillRefs.length > 0 && settled,
    unavailableUnitKeys,
    isLoading: manifestQuery.isLoading || unitsLoading || (!settled && skillResults.some((r) => r.isLoading)),
    isError: manifestQuery.isError || unitsError || (allSkillRefs.length > 0 && unavailableUnitKeys.size === manifestOrderedUnits.length),
  };
}

/**
 * The whole path/skill-tree, statuses computed against the current cursor,
 * over useAllSkillArtifacts's two-stage fetch.
 *
 * This is also the one place the artifact's shape is turned into
 * pathProgress.ts's: standard skills keep their position grouping (so a fork
 * survives into the road), everything else flattens into one content-ordered
 * list (so groupByArc can nest chapters in the order they're authored).
 */
export function useCoursePath(
  course: CourseRef | null | undefined,
  position: PositionKey | null | undefined,
): { path: PathUnit[]; isLoading: boolean; isError: boolean } {
  const { manifestOrderedUnits, skillsByUnitAndKey, skillKeys, skillsReady, unavailableUnitKeys, isLoading, isError } =
    useAllSkillArtifacts(course);
  // Finished skills, joined onto the manifest's branches for the path's
  // per-branch marks (the backend reports only the cursor). A failed or
  // pending fetch just means nothing is marked yet.
  const completedKeys = useCompletedLessons(course?.code).data?.completedLessonKeys;
  const completedSignature = completedKeys ? [...completedKeys].sort().join("|") : "";
  // The Stowage rides on bootstrap (API_SPEC.md §2.18); drawn from it, never from the cursor.
  const stowedKeys = stowedRefs(useBootstrap().data?.stowage);
  const stowedSignature = [...stowedKeys].sort().join("|");

  // Content artifacts are immutable per course version (staleTime: Infinity),
  // so the course, the loaded unit/skill ids and the cursor fully determine
  // the computed path — while the arrays and map above are rebuilt into fresh
  // objects on every render. Memoizing on that signature keeps `path`'s
  // identity stable across unrelated re-renders (a bootstrap refetch on window
  // focus, a sibling query settling); PathPage keys its scroll-to-current-node
  // effect on `path`, and would otherwise yank the reader back on each one.
  const pathSignature = skillsReady
    ? JSON.stringify([
        course?.code,
        course?.version,
        position ?? null,
        manifestOrderedUnits.map((unit) => unit.id),
        skillKeys,
        completedSignature,
        stowedSignature,
      ])
    : "";

  const path = useMemo<PathUnit[]>(() => {
    if (!skillsReady) return [];
    return computePathProgress(
      manifestOrderedUnits.map((unit) => {
        const toInput = (ref: ManifestRef): PathSkillInput => {
          const skill = skillsByUnitAndKey.get(`${unit.id}/${ref.id}`);
          return {
            skillKey: ref.id,
            title: skill?.title ?? ref.id,
            category: skill?.category ?? "standard",
            arc: skill?.arc ?? undefined,
            themes: skill?.themes,
          };
        };

        // Only standard skills sit in the sequence the cursor walks, so only
        // they form positions (keeping these indices comparable with the
        // cursor); every other skill keeps where it was published, as the
        // standard position it follows, so the road can branch it off there.
        // Offline and not downloaded: only its header is drawn.
        if (unavailableUnitKeys.has(unit.id)) {
          return { unitKey: unit.id, title: unit.title, standardPositions: [], otherSkills: [], unavailable: true };
        }
        return {
          unitKey: unit.id,
          title: unit.title,
          ...splitUnitPositions(unit.positions.map((pos) => pos.skills.map(toInput))),
        };
      }),
      position ?? null,
      new Set(completedKeys),
      stowedKeys,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pathSignature stands in for the render-unstable inputs above.
  }, [pathSignature]);

  return { path, isLoading, isError };
}

/**
 * Every unit's vocabulary, grouped by lesson (domain/courseVocabulary.ts's
 * UnitVocab), over the same useAllSkillArtifacts fetch useCoursePath runs on
 * — so it shares those react-query cache entries rather than duplicating the
 * network calls, while keeping vocabulary as its own concern rather than
 * threading tags through PathUnit/PathSkill, which know nothing about them.
 *
 * Every skill in a unit contributes its lessons' tags here, standard or not
 * — a story/conversation/song's vocabulary is still vocabulary — unlike
 * useCoursePath, which only cares about a skill's category for gating.
 */
export function useCourseVocabulary(
  course: CourseRef | null | undefined,
): { units: UnitVocab[]; isLoading: boolean; isError: boolean } {
  const { manifestOrderedUnits, skillsByUnitAndKey, skillsReady, isLoading, isError } = useAllSkillArtifacts(course);

  const vocabUnits: UnitVocab[] = skillsReady
    ? manifestOrderedUnits.map((unit) => ({
        unitKey: unit.id,
        title: unit.title,
        lessons: unit.positions.flatMap((pos) =>
          pos.skills.map((ref): { unitKey: string; skillKey: string; title: string; tags: string[] } => {
            const skill = skillsByUnitAndKey.get(`${unit.id}/${ref.id}`);
            return {
              unitKey: unit.id,
              skillKey: ref.id,
              title: skill?.title ?? ref.id,
              tags: [...new Set(skill?.exercises.flatMap((e) => e.tags) ?? [])],
            };
          }),
        ),
      }))
    : [];

  return { units: vocabUnits, isLoading, isError };
}

/**
 * Resolves a specific, small set of (unitKey, skillKey) refs to their
 * SkillArtifacts — what a session plan (usually one skill) or a checkpoint
 * plan (several, across units) needs, without fetching the whole course tree
 * the way useCoursePath does.
 */
export function useSkillArtifactsForRefs(
  course: CourseRef | null | undefined,
  refs: SkillRef[],
): { skills: Map<string, SkillArtifact>; isLoading: boolean; isError: boolean } {
  const manifestQuery = useCourseManifest(course);

  const neededUnitRefs = Array.from(new Set(refs.map((r) => r.unitKey)))
    .map((unitKey) => manifestQuery.data?.units.find((u) => u.id === unitKey))
    .filter((u): u is ManifestRef => u != null);

  const unitResults = useQueries({
    queries: neededUnitRefs.map((unitRef) => ({
      queryKey: ["content", "unit", course?.code, course?.version, unitRef.id],
      queryFn: () => getUnitArtifact(course!.code, course!.version, unitRef.path),
      enabled: course != null,
      staleTime: Infinity,
    })),
  });

  const unitsByKey = new Map<string, UnitArtifact>();
  neededUnitRefs.forEach((ref, i) => {
    const data = unitResults[i]?.data;
    if (data) unitsByKey.set(ref.id, data);
  });

  const skillRefsToFetch = refs
    .map((r) => {
      // This hook is only ever called with journeyed refs (cursor-driven
      // sessions, checkpoints) whose unitKey is never actually null — the
      // null case belongs to useSkillArtifactsForLessonRefs instead — but
      // the shared SkillRef type allows it, so this stays null-safe.
      const unit = r.unitKey == null ? undefined : unitsByKey.get(r.unitKey);
      // Which position a skill sits at is irrelevant here — this resolves
      // named refs, so it just looks across every position in the unit.
      const skillRef = unit?.positions.flatMap((p) => p.skills).find((s) => s.id === r.skillKey);
      return skillRef ? { key: `${r.unitKey}/${r.skillKey}`, unitKey: r.unitKey, ref: skillRef } : null;
    })
    .filter((x): x is { key: string; unitKey: string; ref: ManifestRef } => x != null);

  const skillResults = useQueries({
    queries: skillRefsToFetch.map(({ ref }) => ({
      queryKey: ["content", "skill", course?.code, course?.version, ref.id],
      queryFn: () => getSkillArtifact(course!.code, course!.version, ref.path),
      enabled: course != null,
      staleTime: Infinity,
    })),
  });

  const skills = new Map<string, SkillArtifact>();
  skillRefsToFetch.forEach(({ key }, i) => {
    const data = skillResults[i]?.data;
    if (data) skills.set(key, data);
  });

  return {
    skills,
    isLoading: manifestQuery.isLoading || unitResults.some((r) => r.isLoading) || skillResults.some((r) => r.isLoading),
    isError: manifestQuery.isError || unitResults.some((r) => r.isError) || skillResults.some((r) => r.isError),
  };
}

/**
 * Resolves a small set of skill refs to their SkillArtifacts via the theme
 * index's own `path` pointers, rather than useSkillArtifactsForRefs' unit-
 * artifact indirection — a standalone ("theme") lesson has no unit artifact
 * to resolve through, and a journey lesson's path is equally available here,
 * so one lookup covers both kinds uniformly. What a deep-dive session
 * (GET /v1/sessions/for-lesson) needs its content from — see
 * useLessonEngine's deep-dive branch. Keyed by the same `${unitKey}/${skillKey}`
 * convention (null-safe) as useSkillArtifactsForRefs, via refKey, so callers
 * that mix both modes don't need to know which one produced a given entry.
 */
export function useSkillArtifactsForLessonRefs(
  course: CourseRef | null | undefined,
  themeIndex: ThemeIndexArtifact | null | undefined,
  refs: SkillRef[],
): { skills: Map<string, SkillArtifact>; isLoading: boolean; isError: boolean } {
  const pathByLessonKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const theme of themeIndex?.themes ?? []) {
      for (const lesson of theme.lessons) map.set(lesson.id, lesson.path);
    }
    return map;
  }, [themeIndex]);

  const refsToFetch = refs
    .map((ref) => {
      const path = pathByLessonKey.get(ref.skillKey);
      return path ? { key: refKey(ref), path } : null;
    })
    .filter((x): x is { key: string; path: string } => x != null);

  const skillResults = useQueries({
    queries: refsToFetch.map(({ path }) => ({
      queryKey: ["content", "skill", course?.code, course?.version, path],
      queryFn: () => getSkillArtifact(course!.code, course!.version, path),
      enabled: course != null,
      staleTime: Infinity,
    })),
  });

  const skills = new Map<string, SkillArtifact>();
  refsToFetch.forEach(({ key }, i) => {
    const data = skillResults[i]?.data;
    if (data) skills.set(key, data);
  });

  return {
    skills,
    isLoading: skillResults.some((r) => r.isLoading),
    isError: skillResults.some((r) => r.isError),
  };
}

/**
 * Every lesson artifact across the WHOLE theme index (deduped — a lesson can
 * appear in several theme buckets), fetched once and shared — small enough
 * in aggregate for a course's theme-tagged lessons to fetch eagerly rather
 * than per-theme or per-page, and every consumer needs the same underlying
 * data anyway (title + category, neither available from ThemeLessonRef
 * alone): ThemesPage's accurate per-theme counts, ThemeBrowsePage's rows,
 * and the Deep Dive remix pool all filter to `category === "standard"`
 * against exactly this map, so this is also the one place that filter needs
 * to be applied correctly rather than three. Cached forever per course
 * version like every other content fetch here (staleTime: Infinity, keyed
 * through to the version) — a version bump is the only thing that
 * invalidates it, and every one of those three consumers shares the same
 * react-query cache entries, so only the first visit in a session actually
 * pays for the fetch.
 */
export function useAllThemeSkillArtifacts(
  course: CourseRef | null | undefined,
  themeIndex: ThemeIndexArtifact | null | undefined,
): { skills: Map<string, SkillArtifact>; isLoading: boolean; isError: boolean } {
  const allRefs = useMemo<SkillRef[]>(() => {
    const seen = new Set<string>();
    const refs: SkillRef[] = [];
    for (const theme of themeIndex?.themes ?? []) {
      for (const lesson of theme.lessons) {
        if (seen.has(lesson.id)) continue;
        seen.add(lesson.id);
        refs.push({ unitKey: null, skillKey: lesson.id });
      }
    }
    return refs;
  }, [themeIndex]);

  return useSkillArtifactsForLessonRefs(course, themeIndex, allRefs);
}
