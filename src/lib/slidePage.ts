// The slide between the Journey and Journey Basics, which lies to its left
// along the vine. Does nothing under "reduce motion".
const DURATION_MS = 320;

/** Slides `element` sideways, from and to a multiple of its own width (1 is off to the right). Resolves when done. */
export async function slidePage(element: HTMLElement | null, from: number, to: number): Promise<void> {
  if (!element || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  // Off to the right would otherwise give the page a horizontal scrollbar.
  const root = document.documentElement;
  root.style.overflowX = "clip";
  try {
    await element.animate(
      [
        { transform: `translateX(${from * 100}%)`, opacity: from === 0 ? 1 : 0 },
        { transform: `translateX(${to * 100}%)`, opacity: to === 0 ? 1 : 0 },
      ],
      { duration: DURATION_MS, easing: "cubic-bezier(0.4, 0, 0.2, 1)" },
    ).finished;
  } catch {
    // Cancelled: the page was left mid-slide.
  } finally {
    root.style.overflowX = "";
  }
}

/** Scrolls to the top, where the vine is, so it's plain where Basics lies. Resolves once there (or after a moment, if interrupted). */
export async function scrollToVine(): Promise<void> {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: still ? "instant" : "smooth" });
  const deadline = performance.now() + 1000;
  while (window.scrollY > 0 && performance.now() < deadline) await new Promise(requestAnimationFrame);
}

/** Location state PathPage reads: come back to the top, where the vine is, not to the current Parsle. */
export const FROM_BASICS = { fromBasics: true } as const;

export function cameFromBasics(state: unknown): boolean {
  return typeof state === "object" && state !== null && "fromBasics" in state;
}
