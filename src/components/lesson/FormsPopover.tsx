import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "../common/Button";
import styles from "./VerbFormsModal.module.css";

/** Breathing room kept between the popover and the viewport edge, and between it and its word. */
const MARGIN = 8;

/**
 * The floating card the verb-forms and word-forms views open in.
 *
 * A popover, not a modal: it sits beside the word with no backdrop, so the
 * lesson stays visible and usable, and it goes away by itself shortly after
 * the pointer leaves it and its word (the parent's hover closer, wired through
 * `onPointerEnter`/`onPointerLeave`). Escape, the Close button and a press
 * outside it also dismiss it — the last being what closes it on touch, which
 * has no hover. Portalled to the body: it opens from inside running text,
 * whose ancestors may be transformed or clipped.
 */
export function FormsPopover({
  anchorEl,
  onClose,
  onPointerEnter,
  onPointerLeave,
  titleId,
  layoutKey,
  children,
}: {
  /** The word it opened from: where it is placed, and a press on it is not "outside". */
  anchorEl: HTMLElement | null;
  onClose: () => void;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  /** The id of the heading that labels it. */
  titleId: string;
  /** Changes when the content's size may change, so the card is placed again. */
  layoutKey?: string;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<{
    left: number;
    top: number;
    maxHeight: number;
  } | null>(null);
  // Below the word when there is room, else above; always inside the viewport.
  // Re-run on scroll and resize, since the coordinates are viewport-fixed.
  useLayoutEffect(() => {
    function place() {
      const dialog = dialogRef.current;
      if (!dialog || !anchorEl) return;
      const anchor = anchorEl.getBoundingClientRect();
      const width = dialog.offsetWidth;
      const height = dialog.scrollHeight;
      const left = Math.min(
        Math.max(anchor.left + anchor.width / 2 - width / 2, MARGIN),
        Math.max(MARGIN, window.innerWidth - MARGIN - width),
      );
      const roomBelow = window.innerHeight - anchor.bottom - 2 * MARGIN;
      const roomAbove = anchor.top - 2 * MARGIN;
      const below = height <= roomBelow || roomBelow >= roomAbove;
      const maxHeight = Math.max(120, below ? roomBelow : roomAbove);
      const used = Math.min(height, maxHeight);
      setPlacement({
        left,
        top: below ? anchor.bottom + MARGIN : anchor.top - MARGIN - used,
        maxHeight,
      });
    }
    place();
    window.addEventListener("scroll", place, { capture: true, passive: true });
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, { capture: true });
      window.removeEventListener("resize", place);
    };
  }, [anchorEl, layoutKey]);

  // Move focus into the popover on open, so a keyboard user lands in it.
  useEffect(() => {
    dialogRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    function onPointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (dialogRef.current?.contains(target) || anchorEl?.contains(target)) return;
      onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [anchorEl, onClose]);

  return createPortal(
    <div
      ref={dialogRef}
      className={styles.dialog}
      role="dialog"
      tabIndex={-1}
      aria-labelledby={titleId}
      style={
        placement
          ? {
              left: placement.left,
              top: placement.top,
              maxHeight: placement.maxHeight,
            }
          : { visibility: "hidden" }
      }
      onClick={(event) => event.stopPropagation()}
      onPointerEnter={(event) => event.pointerType !== "touch" && onPointerEnter()}
      onPointerLeave={(event) => event.pointerType !== "touch" && onPointerLeave()}
      // Enter on a control here must not reach useAnswerConfirmation's window
      // listener, which would move the lesson on.
      onKeyDown={(event) => {
        if (event.key === "Enter") event.stopPropagation();
      }}
    >
      {children}

      <div className={styles.actions}>
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>,
    document.body,
  );
}
