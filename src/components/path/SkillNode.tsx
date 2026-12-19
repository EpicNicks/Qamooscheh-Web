import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { PathSkill, PositionKey } from "../../domain/pathProgress";
import { usePathTheme } from "../../theme/PathThemeContext";
import { useBootstrap } from "../../hooks/useBootstrap";
import { useThemeIndex } from "../../hooks/useCourseContent";
import { LessonStartPopover } from "./LessonStartPopover";
import { DeepDiveChooserModal } from "./DeepDiveChooserModal";
import { StowFlow } from "./StowFlow";
import { StowedMark } from "./StowedMark";
import { useSkillActions } from "./useSkillActions";
import { LeafLabel, TitlePlate, type PlateTone } from "./parsley/TitlePlate";
import { sideSkillRoute } from "../../domain/skillRoute";
import styles from "./SkillNode.module.css";

/**
 * `"node"` is a lesson on the road: its title on a plate over the parsley
 * leaf SkillRoad draws under it. `"story"` is the same for a story or
 * listening lesson off the road. `"row"` is the skill rendered as a
 * full-width card for SkillList. One component with all three, so the
 * status handling (locked / unlocked / current) can't drift between them.
 */
export type SkillNodeLayout = "node" | "row" | "story";

interface SkillNodeProps {
  skill: PathSkill;
  layout?: SkillNodeLayout;
  /** The checkpoint target for "test out of this lesson" — only ever relevant to the one node that's actually "current" (see PathPage). Absent/null for SkillList, which never renders a "current" standard skill. */
  nextSkipTarget?: PositionKey | null;
  /** Set only for a fork's alternates: a finished one gets a blue check. */
  markCompleted?: boolean;
  /** The other alternates at a fork's position, so a passed-over one is told apart from a lesson tested out of. */
  siblings?: readonly PathSkill[];
  /** On the road: whether the leaf under it has finished opening, so the title sits on its palm. */
  leafOpen?: boolean;
}

export function SkillNode({ skill, layout = "node", nextSkipTarget = null, markCompleted = false, siblings = [], leafOpen = false }: SkillNodeProps) {
  const navigate = useNavigate();
  const theme = usePathTheme();
  // A story on the road is gated by what it follows, not just by its unit.
  const status = layout === "story" ? skill.roadStatus : skill.status;
  const locked = status === "locked";
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [deepDiveOpen, setDeepDiveOpen] = useState(false);
  const [stowOpen, setStowOpen] = useState(false);
  // Independent react-query subscription rather than a prop drilled down from
  // PathPage — matches Sidebar.tsx's own pattern, and costs nothing extra:
  // both queries are already cached from whichever page fetched them first.
  const bootstrap = useBootstrap();
  const themeIndex = useThemeIndex(bootstrap.data?.course ?? null);
  const actions = useSkillActions(skill, nextSkipTarget, themeIndex.data, siblings);

  function handleClick() {
    if (locked) return;

    if (skill.category !== "standard") {
      // Stories/conversations/songs are read straight through, in authored
      // order — they never become "current" (only standard positions do), and
      // GET /v1/checkpoint rejects a non-standard target, so routing them to
      // checkpoint the way standard skills go would make every one of them
      // dead on tap.
      // A story opens in the reader, with its exercises a "Practise" button
      // away; conversations and songs go straight to the exercises. A
      // listening lesson opens in the lesson player (sideSkillRoute).
      navigate(sideSkillRoute(skill));
      return;
    }

    // Duolingo-style: tapping a standard skill (current, a past one being
    // revisited, or the one locked placement-target node) offers a choice
    // rather than jumping straight in — see LessonStartPopover. This is also
    // the only way to reach "Review vocabulary" from a skill that isn't
    // current, since a completed skill's node otherwise has no popover at all.
    setPopoverOpen(true);
  }

  const label =
    layout === "story"
      ? `${skill.category === "listening" ? "Listening lesson" : "Story"}: ${skill.title}${skill.completed ? ", done" : locked ? ", locked" : ""}`
      : layout === "node"
        ? `${skill.title}, ${skill.stowed ? "stowed" : status === "locked" ? "locked" : status === "current" ? "current Parsle" : "completed"}${markCompleted && skill.completed && status !== "unlocked" ? ", completed" : ""}`
        : skill.stowed
          ? `${skill.title}, stowed`
          : undefined;

  let button;
  if (layout === "row") {
    const classes = [styles.node, styles[status], styles.row, skill.stowed && styles.stowed].filter(Boolean).join(" ");
    const icon = theme.icons[skill.category];
    button = (
      <button ref={buttonRef} type="button" className={classes} disabled={locked} onClick={handleClick} title={skill.title} aria-label={label}>
        {icon != null && <span className={styles.icon}>{icon}</span>}
        <span className={styles.title}>{skill.title}</span>
        {skill.stowed && <StowedMark />}
      </button>
    );
  } else {
    // No icons or tag symbols on the parsley road: the leaf carries the title alone, as on Android.
    const tone: PlateTone =
      locked || skill.stowed ? "muted" : layout === "story" ? (skill.completed ? "text" : "current") : status === "current" ? "current" : "text";
    // A finished story, or a finished alternate of a fork (blue, like the one still open beside it).
    const check = layout === "story" ? (skill.completed ? "primary" : undefined) : markCompleted && skill.completed ? "current" : undefined;
    button = (
      <button
        ref={buttonRef}
        type="button"
        className={[styles.leafNode, layout === "story" && styles.storyLeaf].filter(Boolean).join(" ")}
        disabled={locked}
        onClick={handleClick}
        title={skill.title}
        aria-label={label}
      >
        <LeafLabel open={leafOpen}>
          <TitlePlate text={skill.title} tone={tone} check={check} />
        </LeafLabel>
      </button>
    );
  }

  return (
    <>
      {button}
      {popoverOpen && (
        <LessonStartPopover
          anchorRef={buttonRef}
          primaryLabel={actions.primaryLabel}
          onPrimary={actions.onPrimary}
          onDeepDive={
            actions.hasDeepDive
              ? () => {
                  setPopoverOpen(false);
                  setDeepDiveOpen(true);
                }
              : undefined
          }
          onSkip={actions.onSkip}
          onReviewVocabulary={actions.onReviewVocabulary}
          onStow={
            actions.canStow
              ? () => {
                  setPopoverOpen(false);
                  setStowOpen(true);
                }
              : undefined
          }
          onClose={() => setPopoverOpen(false)}
        />
      )}
      {deepDiveOpen && <DeepDiveChooserModal lessonKey={skill.skillKey} onClose={() => setDeepDiveOpen(false)} />}
      {stowOpen && <StowFlow lessonKey={skill.skillKey} onRetry={actions.onPrimary} onClose={() => setStowOpen(false)} />}
    </>
  );
}
