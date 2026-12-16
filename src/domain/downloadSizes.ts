// What a course download choice holds and how big it is (ledger:
// course-offline-download-choice). Pure: the sizes come from the manifest
// (API_SPEC.md, "Download sizes in the manifest") and audio.json, and what is
// already on the device is handed in by the caller (lib/offlineDownload.ts),
// which reads Cache Storage for it.
import type { CourseManifest } from "../types/content";

/** "window": the current unit and the next 2. "current": the current unit only. "whole": every unit, the theme lessons too. */
export type DownloadScope = "window" | "current" | "whole";

/** How many units after the current one the "window" scope holds. */
export const WINDOW_AHEAD = 2;

/** A size to show beside a choice. `approximate` marks an estimate ("about 12 MB"), for a version published without exact sizes or a partly downloaded voice. */
export interface DownloadSize {
  bytes: number;
  approximate: boolean;
}

/** What of a course version is already on this device. Everything left out counts as missing. */
export interface OnDevice {
  /** lexemes.json, themes.json, audio.json, verbs.json and basics.json are all cached. */
  indexes?: boolean;
  /** Every theme lesson under lessons/ is cached. */
  themeLessons?: boolean;
  /** Unit keys whose text (unit JSON and every skill JSON) is cached. */
  unitText?: ReadonlySet<string>;
  /** Voice id -> unit keys every recording of which, in that voice, is cached. */
  unitAudio?: ReadonlyMap<string, ReadonlySet<string>>;
  /**
   * Voice id -> unit key -> the share (0..1) of the unit's recordings, in that voice, still missing.
   * Read from the unit's own lessons, so it is known for an update whose lessons are not downloaded yet.
   * The unit's `audioBytes` scaled by it is an estimate (recordings differ in size).
   */
  unitAudioMissing?: ReadonlyMap<string, ReadonlyMap<string, number>>;
  /** Unit keys whose recordings could not be worked out (their lessons could not be read): counted in full, as an estimate. */
  unitAudioUnknown?: ReadonlySet<string>;
  /** Voice id -> the share (0..1) of that voice's recordings still missing, when known. */
  voiceMissing?: ReadonlyMap<string, number>;
  /** Voices whose Journey Basics recordings are all cached. */
  basicsAudio?: ReadonlySet<string>;
}

/** Just the parts of the manifest and audio.json the arithmetic reads. */
export interface SizeSource {
  manifest: Pick<CourseManifest, "units" | "sizes">;
  /** audio.json's voices; only `id` and `bytes` are read. */
  voices?: readonly { id: string; bytes?: number }[];
}

/**
 * Indices of the units a scope holds, given the index of the current unit
 * (clamped into range; an unknown position counts as the first unit).
 */
export function unitWindow(unitCount: number, currentUnitIndex: number, scope: DownloadScope): number[] {
  if (unitCount <= 0) return [];
  if (scope === "whole") return Array.from({ length: unitCount }, (_, i) => i);
  const start = Math.min(Math.max(currentUnitIndex, 0), unitCount - 1);
  const end = scope === "window" ? Math.min(start + WINDOW_AHEAD, unitCount - 1) : start;
  return Array.from({ length: end - start + 1 }, (_, i) => start + i);
}

/** The unit keys a scope holds. */
export function unitKeysInScope(units: readonly { id: string }[], currentUnitIndex: number, scope: DownloadScope): string[] {
  return unitWindow(units.length, currentUnitIndex, scope).map((i) => units[i].id);
}

const isSize = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

/**
 * The text a choice still has to download: the indexes, the chosen units'
 * text and, for the whole course, the theme lessons, leaving out whatever
 * `onDevice` says is cached. Null when the manifest has no sizes for a part
 * that is still missing: there is no honest figure to show then.
 */
export function textDownloadSize(source: SizeSource, currentUnitIndex: number, scope: DownloadScope, onDevice: OnDevice = {}): DownloadSize | null {
  const { units, sizes } = source.manifest;
  let bytes = 0;
  if (!onDevice.indexes) {
    if (!isSize(sizes?.indexBytes)) return null;
    bytes += sizes.indexBytes + (sizes.basicsBytes ?? 0);
  }
  if (scope === "whole" && !onDevice.themeLessons) {
    // A course with no theme lessons may leave the field out.
    const theme = sizes?.themeLessonBytes ?? (sizes ? 0 : undefined);
    if (!isSize(theme)) return null;
    bytes += theme;
  }
  for (const i of unitWindow(units.length, currentUnitIndex, scope)) {
    const unit = units[i];
    if (onDevice.unitText?.has(unit.id)) continue;
    if (!isSize(unit.bytes)) return null;
    bytes += unit.bytes;
  }
  return { bytes, approximate: false };
}

/**
 * The recordings a choice still has to download, in the ticked `voices` only.
 * A unit window sums the units' per-voice `audioBytes`, skipping a unit whose
 * recordings in that voice are all cached; the whole course is audio.json's
 * per-voice total, scaled down by the share still missing when that is known.
 *
 * Without per-unit sizes a window is estimated as the voice's total times the
 * window's share of the units (`approximate`); without that either, null.
 * Never throws.
 */
export function audioDownloadSize(
  source: SizeSource,
  currentUnitIndex: number,
  scope: DownloadScope,
  voices: readonly string[],
  onDevice: OnDevice = {},
): DownloadSize | null {
  const { units } = source.manifest;
  const voiceTotal = (voice: string) => source.voices?.find((v) => v.id === voice)?.bytes;
  let bytes = 0;
  let approximate = false;

  if (scope === "whole") {
    for (const voice of new Set(voices)) {
      const total = voiceTotal(voice);
      if (!isSize(total)) return null;
      const missing = onDevice.voiceMissing?.get(voice);
      if (missing === undefined || missing >= 1) {
        bytes += total;
      } else if (missing > 0) {
        bytes += Math.round(total * missing);
        approximate = true;
      }
    }
    return { bytes, approximate };
  }

  const window = unitWindow(units.length, currentUnitIndex, scope);
  for (const voice of new Set(voices)) {
    // Every choice with audio holds the Basics recordings, which belong to no unit.
    if (!onDevice.basicsAudio?.has(voice)) bytes += source.manifest.sizes?.basicsAudioBytes?.[voice] ?? 0;
    const cached = onDevice.unitAudio?.get(voice);
    const missingUnits = window.filter((i) => !cached?.has(units[i].id));
    if (missingUnits.length === 0) continue;
    if (missingUnits.every((i) => units[i].audioBytes !== undefined)) {
      // A unit the voice recorded nothing for is left out of its map: zero, not unknown.
      for (const i of missingUnits) {
        const unitBytes = units[i].audioBytes?.[voice] ?? 0;
        const full = isSize(unitBytes) ? unitBytes : 0;
        const missing = onDevice.unitAudioMissing?.get(voice)?.get(units[i].id);
        if (missing !== undefined && missing < 1) {
          bytes += Math.round(full * Math.max(missing, 0));
          if (missing > 0) approximate = true;
        } else {
          bytes += full;
          if (missing === undefined && full > 0 && onDevice.unitAudioUnknown?.has(units[i].id)) approximate = true;
        }
      }
      continue;
    }
    const total = voiceTotal(voice);
    if (!isSize(total) || units.length === 0) return null;
    bytes += Math.round((total * missingUnits.length) / units.length);
    approximate = true;
  }
  return { bytes, approximate };
}

/** "12.3 MB", "850 KB"; "about 12 MB" for an estimate. */
export function formatDownloadSize(size: DownloadSize): string {
  const { bytes, approximate } = size;
  const mb = bytes / 1_000_000;
  let text: string;
  if (bytes < 1_000_000) text = `${Math.max(1, Math.round(bytes / 1000))} KB`;
  else if (approximate || mb >= 100) text = `${Math.round(mb)} MB`;
  else text = `${mb.toFixed(1)} MB`;
  if (bytes === 0) text = "0 KB";
  return approximate ? `about ${text}` : text;
}
