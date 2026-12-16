import { useState, type RefObject } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { offersBasics } from "../../domain/basics";
import type { PathUnit } from "../../domain/pathProgress";
import { hasReadyPrompt } from "../../domain/stowage";
import { useBasics } from "../../hooks/useBasics";
import { useBootstrap } from "../../hooks/useBootstrap";
import { useLocalAppPref } from "../../hooks/useLocalAppPref";
import { quitLessonOf } from "../../lib/quitLesson";
import { scrollToVine, slidePage } from "../../lib/slidePage";
import { Button } from "../common/Button";
import { StowDialog } from "../path/StowDialog";
import dialogStyles from "../path/StowDialog.module.css";
import styles from "./Basics.module.css";

/**
 * Asked on the Journey after a first-unit Parsle is quit partway: would the
 * learner rather go over the basics first? Yes goes there along the vine. No,
 * or Escape, stays; "Don't ask again" is kept on this device only.
 */
export function BasicsOffer({ path, pageRef }: { path: PathUnit[]; pageRef: RefObject<HTMLElement | null> }) {
  const location = useLocation();
  const navigate = useNavigate();
  const bootstrap = useBootstrap();
  const { available, lessons, statuses, statusesKnown } = useBasics();
  const [dismissed, setDismissed] = useLocalAppPref("basicsOfferDismissed", true);
  const [remindersOn] = useLocalAppPref("stowReminders", true);
  const [dontAskAgain, setDontAskAgain] = useState(false);

  const quitLesson = quitLessonOf(location.state);
  if (!quitLesson || dismissed || !available || !lessons?.length || !statusesKnown) return null;
  // One question at a time: the Stow reminder goes first.
  if (remindersOn && hasReadyPrompt(bootstrap.data?.stowage ?? [])) return null;
  if (!offersBasics(quitLesson, path, statuses)) return null;

  function answer() {
    if (dontAskAgain) setDismissed(true);
    // Forgotten from the history entry too, so a reload or coming back doesn't ask again.
    navigate("/path", { replace: true, state: null });
  }

  async function goToBasics() {
    answer();
    await scrollToVine();
    await slidePage(pageRef.current, 0, 1);
    navigate("/basics");
  }

  return (
    <StowDialog title="Go over the basics first?" titleId="basics-offer-title" onDismiss={answer}>
      <p className={dialogStyles.body}>Journey Basics has short lessons on the letters and how the script works. This Parsle will still be here after.</p>
      <label className={styles.offerCheckbox}>
        <input type="checkbox" checked={dontAskAgain} onChange={(event) => setDontAskAgain(event.target.checked)} />
        Don't ask again
      </label>
      <div className={dialogStyles.actions}>
        <Button onClick={() => void goToBasics()}>Yes, show me</Button>
        <Button variant="secondary" onClick={answer}>
          No thanks
        </Button>
      </div>
    </StowDialog>
  );
}
