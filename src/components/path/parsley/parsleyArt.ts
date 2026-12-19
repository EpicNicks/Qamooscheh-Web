// The Journey's parsley (Qamooscheh-Android feature/learn ParsleyArt.kt): the
// shapes both renderers agree on. The Rive renderer is RiveParsley.tsx; the
// flat stand-in for when the runtime can't load is StaticParsley.tsx.

/** A lesson's leaf: a closed bud until reached, then open. `opening` plays the change once. */
export type LeafPose = "closed" | "opening" | "open";

/** A lesson's vine: a seed bud until done, then grown to the next lesson. `growing` plays the change once. */
export type VinePose = "idle" | "growing" | "grown";

/** Where a vine starts inside its own box, how far down it reaches and how far sideways it ends up, all in px. */
export interface VineShape {
  startX: number;
  startY: number;
  length: number;
  endOffsetX: number;
}

/**
 * The leaf's box, in the units of its Rive artboard (400 square). The art is
 * drawn whole so the sparkles are not cut off; these say which part of it
 * lines up with a node.
 */
export const LeafArtboard = {
  SIZE: 400,
  STEM_X: 200,
  /** The open leaf's height, which fills a node, and the middle of it. */
  HEIGHT: 243,
  LEAF_CENTRE_Y: 233,
  /** The middle of the closed bud. */
  BUD_CENTRE_Y: 135,
} as const;

/** One px per this many vine artboard units: a stem about 4px wide. */
export const VINE_PX_PER_UNIT = 0.22;

/** How far the vine's bends swing, in artboard units. */
export const VINE_AMPLITUDE = 28;

/** The vine's "Grow Down" timeline: 240 frames at 60fps. */
export const VINE_MS = 4000;

/** The leaf's "Opening" timeline (110 frames) and the blend into it. */
export const LEAF_MS = 2000;

/** A node's height for its width: the open leaf fills it, with the title across the middle. */
export const NODE_HEIGHT_RATIO = 1.2;

/** How much the closed bud is enlarged: at the open leaf's scale the title plate would cover it whole. */
export const BUD_SCALE = 2.3;

/** How far above the node's centre a label sits on an open leaf, as a share of the node's height: on the leaf's palm. */
export const LABEL_RAISE = 0.2;

/** Room around a vine inside its box, for its leaves and bends: the artboard clips at the box, and a vine winds further than Android's 24 allow. */
export const VINE_MARGIN_X = 48;
export const VINE_MARGIN_Y = 16;

/** A vine starts under the middle of its leaf, which hides its first stretch, and ends just under the next leaf's stem. */
export const VINE_END_TUCK = 6;
