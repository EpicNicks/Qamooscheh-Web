import type { ReactNode } from "react";
import styles from "./TitlePlate.module.css";

export type PlateTone = "muted" | "current" | "text";

/**
 * A node's title on a plate, so it stays legible over its leaf. `check` draws
 * a done mark in that colour on its bottom corner; `badge` sits in the same
 * box, for the top corner. `subtitle` is a smaller, muted line under the title.
 */
export function TitlePlate({ text, tone, check, badge, subtitle }: { text: string; tone: PlateTone; check?: "primary" | "current"; badge?: ReactNode; subtitle?: string }) {
  return (
    <span className={styles.plateBox}>
      <span className={styles.plate}>
        <span className={[styles.title, styles[tone]].join(" ")}>{text}</span>
        {subtitle && <span className={styles.subtitle}>{subtitle}</span>}
      </span>
      {badge}
      {check && (
        <span className={[styles.check, styles[`check_${check}`]].join(" ")} aria-hidden="true">
          ✓
        </span>
      )}
    </span>
  );
}

/**
 * Places what is written on a leaf over the node's centre, where the closed
 * bud is. Once the leaf has finished opening (`open`) it moves up onto the
 * open leaf's palm (parsleyArt.ts LABEL_RAISE), over 0.6s. Only the label
 * moves: the node's tap target stays put.
 */
export function LeafLabel({ open, children }: { open: boolean; children: ReactNode }) {
  return <span className={[styles.label, open && styles.raised].filter(Boolean).join(" ")}>{children}</span>;
}
