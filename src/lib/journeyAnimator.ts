// How the Journey plays a JourneyTransition (Qamooscheh-Android
// feature/learn JourneyAnimator.kt). The road's parsley does the animating;
// this only tells it which vines and leaves are still waiting or playing,
// and releases them in order, for as long as each takes.
import { useSyncExternalStore } from "react";
import type { JourneyTransition } from "../domain/pathProgress";
import { LEAF_MS, VINE_MS, type LeafPose, type VinePose } from "../components/path/parsley/parsleyArt";

export interface JourneyAnimator {
  /** Called before the road is first drawn with the finished lesson, so nothing new shows as already grown. */
  hold(transition: JourneyTransition): void;
  /** Grows the newly walked vines and the side vines to the newly reached stories, all together. Resolves when done. */
  drawEdges(edges: JourneyTransition["edges"], storyKeys: string[]): Promise<void>;
  /** Opens the leaves of the newly reached Parsles together (a fork has several). Resolves when done. */
  playUnlock(skillKeys: string[]): Promise<void>;
  /** Lets go of anything still held: everything shows as it is. */
  release(): void;
}

type Phase = "waiting" | "playing";

const edgePhase = new Map<string, Phase>();
const branchPhase = new Map<string, Phase>();
const unlockPhase = new Map<string, Phase>();
const listeners = new Set<() => void>();
let version = 0;

const edgeKey = (from: string, to: string) => `${from}\u0000${to}`;

function changed() {
  version++;
  for (const listener of listeners) listener();
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const roadJourneyAnimator: JourneyAnimator = {
  hold(transition) {
    for (const { from, to } of transition.edges) edgePhase.set(edgeKey(from, to), "waiting");
    for (const key of transition.openedStoryKeys) branchPhase.set(key, "waiting");
    for (const key of [...transition.unlockedSkillKeys, ...transition.openedStoryKeys]) unlockPhase.set(key, "waiting");
    changed();
  },
  async drawEdges(edges, storyKeys) {
    if (edges.length === 0 && storyKeys.length === 0) return;
    for (const { from, to } of edges) edgePhase.set(edgeKey(from, to), "playing");
    for (const key of storyKeys) branchPhase.set(key, "playing");
    changed();
    await wait(VINE_MS);
    for (const { from, to } of edges) edgePhase.delete(edgeKey(from, to));
    for (const key of storyKeys) branchPhase.delete(key);
    changed();
  },
  async playUnlock(skillKeys) {
    if (skillKeys.length === 0) return;
    for (const key of skillKeys) unlockPhase.set(key, "playing");
    changed();
    await wait(LEAF_MS);
    for (const key of skillKeys) unlockPhase.delete(key);
    changed();
  },
  release() {
    if (edgePhase.size + branchPhase.size + unlockPhase.size === 0) return;
    edgePhase.clear();
    branchPhase.clear();
    unlockPhase.clear();
    changed();
  },
};

function poseOf(phases: (Phase | undefined)[], done: boolean) {
  if (phases.includes("waiting")) return "waiting";
  if (phases.includes("playing")) return "playing";
  return done ? "done" : "waiting";
}

/** What the road asks to draw each vine and leaf in its pose of the moment. */
export interface RoadPoses {
  /** The vine from any of `from` towards `to`, given whether it is `grown` once everything has played. */
  vine(from: readonly string[], to: readonly string[], grown: boolean): VinePose;
  /** A side vine serving `storyKeys`. */
  branch(storyKeys: readonly string[], grown: boolean): VinePose;
  leaf(skillKeys: readonly string[], reached: boolean): LeafPose;
}

const VINE: Record<string, VinePose> = { waiting: "idle", playing: "growing", done: "grown" };
const LEAF: Record<string, LeafPose> = { waiting: "closed", playing: "opening", done: "open" };

const poses: RoadPoses = {
  vine: (from, to, grown) => VINE[poseOf(from.flatMap((f) => to.map((t) => edgePhase.get(edgeKey(f, t)))), grown)],
  branch: (storyKeys, grown) => VINE[poseOf(storyKeys.map((k) => branchPhase.get(k)), grown)],
  leaf: (skillKeys, reached) => LEAF[poseOf(skillKeys.map((k) => unlockPhase.get(k)), reached)],
};

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The poses, re-rendering whenever a transition holds, plays or lets go of something. */
export function useRoadPoses(): RoadPoses {
  useSyncExternalStore(subscribe, () => version);
  return poses;
}
