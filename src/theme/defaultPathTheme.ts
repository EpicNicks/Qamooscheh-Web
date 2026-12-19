// The one theme this pass ships. Everything a culture-specific skin would
// want to change lives here or in the matching CSS module — the road geometry
// (SkillRoad/computeRoadLayout) and the list (SkillList) read all of it
// through PathThemeContext and hardcode none of it.
import type { ComponentType, ReactNode } from "react";
import type { SkillCategory } from "../domain/enums";
import type { RoadLayoutConfig } from "../domain/roadLayout";
import styles from "./defaultPathTheme.module.css";

export interface PathTheme {
  id: string;
  /** Scopes the --path-* custom properties; applied to the wrapper PathThemeProvider renders. */
  className: string;
  layout: RoadLayoutConfig;
  /**
   * Road metrics for the phone/tablet-portrait breakpoint
   * (theme/breakpoints.ts). Optional: a skin that doesn't supply one just
   * uses `layout` everywhere.
   */
  mobileLayout?: RoadLayoutConfig;
  /** What each skill category's node shows. Previously a hardcoded map inside SkillNode. `null` shows no icon, leaving the card to its title. */
  icons: Record<SkillCategory, ReactNode>;
  /**
   * An optional decorative layer painted behind the road — where a
   * culture-specific skin would put its accent artwork (a Persian tile
   * pattern, a Japanese wave motif). Undefined means none, which is the
   * neutral default this pass ships.
   *
   * A component rather than a background-image custom property because the
   * interesting cases are inline SVG that has to scale with the road and
   * react to the theme's own colour tokens. It receives a className that
   * positions it; it should not position itself.
   */
  motif?: ComponentType<{ className?: string }>;
}

/**
 * Android's DefaultPathTheme: parsley leaves half as large again as the old
 * tiles, a 150px node (--skill-node-width, defaultPathTheme.module.css) in a
 * 320-unit logical width, 1.2 times as tall as it is wide. Rows are as much
 * taller, so the vines between them keep their length.
 *
 * `mobileLayout` shortens rows so more of the road fits on a phone and
 * shrinks the node to 126px (nodeHalfWidth 63). `logicalWidth` is a
 * coordinate space, not a size: only the RATIOS `branchSpread/logicalWidth`
 * and `nodeHalfWidth/logicalWidth` matter. Everything is restated (not
 * omitted) so a skin can't lose a value by forgetting `mobileLayout`
 * inherits nothing from `layout`.
 */
export const defaultPathTheme: PathTheme = {
  id: "default",
  className: styles.theme,
  layout: {
    rowHeight: 265,
    spurRowHeight: 190,
    branchSpread: 110,
    logicalWidth: 320,
    nodeHalfWidth: 75,
    storyOffset: 110,
    storyHalfWidth: 75,
  },
  mobileLayout: {
    rowHeight: 230,
    spurRowHeight: 158,
    branchSpread: 108,
    logicalWidth: 320,
    nodeHalfWidth: 63,
    storyOffset: 110,
    storyHalfWidth: 63,
  },
  icons: {
    // No bullet: an ordinary lesson is the default, so its card is just its title.
    standard: null,
    story: "📖",
    conversation: "💬",
    song: "🎵",
    listening: "🎧",
  },
  // No motif: the default theme is deliberately neutral, and "none" is a
  // supported answer rather than a gap waiting for placeholder artwork.
  motif: undefined,
};
