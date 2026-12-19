import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { positionBranches, type PathPosition, type PositionKey } from "../../domain/pathProgress";
import { useBootstrap } from "../../hooks/useBootstrap";
import { useThemeIndex } from "../../hooks/useCourseContent";
import { SkillGroupModal } from "./SkillGroupModal";
import { DeepDiveChooserModal } from "./DeepDiveChooserModal";
import { StowFlow } from "./StowFlow";
import { skillStartRoute } from "../../domain/skillRoute";
import { LeafLabel, TitlePlate } from "./parsley/TitlePlate";
import nodeStyles from "./SkillNode.module.css";
import styles from "./SkillGroupNode.module.css";

/**
 * The mobile stand-in for a forked standard position: one leaf instead of N,
 * with a count badge on its plate, opening SkillGroupModal to let the learner pick an alternate. Only ever
 * rendered for a `positions[i].skills.length > 1` position — which, since a
 * fork only ever comes from `standardPositions` (pathProgress.ts), means
 * every skill inside is guaranteed `category === "standard"`; this never
 * needs SkillNode's `/story/...` branch.
 *
 * Shares SkillNode's leaf node, so the two node kinds can't drift apart. It
 * grows one vine, once any of its lessons is done (domain/roadVines.ts).
 */
export function SkillGroupNode({ position, nextSkipTarget, leafOpen = false }: { position: PathPosition; nextSkipTarget: PositionKey | null; leafOpen?: boolean }) {
  const locked = position.status === "locked";
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [deepDiveLessonKey, setDeepDiveLessonKey] = useState<string | null>(null);
  const [stowLessonKey, setStowLessonKey] = useState<string | null>(null);
  const navigate = useNavigate();
  const bootstrap = useBootstrap();
  const themeIndex = useThemeIndex(bootstrap.data?.course ?? null);
  const branches = positionBranches(position);
  const titles = position.skills.map((s) => s.title);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={nodeStyles.leafNode}
        disabled={locked}
        onClick={() => setModalOpen(true)}
        aria-haspopup="dialog"
        aria-label={`${position.skills.length} Parsle choices${branches && branches.done > 0 ? `, ${branches.done} of ${branches.total} done` : ""}: ${titles.join(", ")}`}
        title={titles.join(" · ")}
      >
        <LeafLabel open={leafOpen}>
          <TitlePlate
            text={`${position.skills.length} Parsles`}
            tone={locked ? "muted" : position.status === "current" ? "current" : "text"}
            check={branches && branches.done === branches.total ? "primary" : undefined}
            badge={<span className={styles.countPill}>{position.skills.length}</span>}
          />
        </LeafLabel>
      </button>
      {modalOpen && (
        <SkillGroupModal
          skills={position.skills}
          nextSkipTarget={nextSkipTarget}
          originRef={buttonRef}
          onClose={() => setModalOpen(false)}
          onDeepDive={(skillKey) => {
            setModalOpen(false);
            setDeepDiveLessonKey(skillKey);
          }}
          onStow={(skillKey) => {
            setModalOpen(false);
            setStowLessonKey(skillKey);
          }}
          themeIndex={themeIndex.data}
        />
      )}
      {stowLessonKey && (
        <StowFlow
          lessonKey={stowLessonKey}
          onRetry={() => {
            const skill = position.skills.find((s) => s.skillKey === stowLessonKey);
            if (skill) navigate(skillStartRoute(skill, position.skills));
          }}
          onClose={() => setStowLessonKey(null)}
        />
      )}
      {deepDiveLessonKey && (
        <DeepDiveChooserModal lessonKey={deepDiveLessonKey} onClose={() => setDeepDiveLessonKey(null)} />
      )}
    </>
  );
}
