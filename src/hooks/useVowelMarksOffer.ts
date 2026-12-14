// Whether to show the one-time "turn off vowel marks?" offer
// (Qamooscheh-Android#180, ledger vowel-marks-offer) before a Parsle, and its
// answer. Asked once per account: only when the server has said it was never
// answered, so offline (or if the server takes too long) it isn't shown.
import { useCallback, useEffect, useState } from "react";
import { answerVowelMarksOffer, vowelMarksOfferAnswered } from "../lib/displayPrefsSync";

/** How long a Parsle waits for the server before deciding the offer can't be checked now. */
export const OFFER_LOOKUP_TIMEOUT_MS = 3000;

export type VowelMarksOfferState = "deciding" | "show" | "none";

/**
 * `eligible`: everything the client can tell on its own (a Persian journey
 * Parsle in unit 2 or later, before its first answer, with vowel marks on).
 * "deciding" while the server is asked; any other offer before the Parsle
 * waits until this is "none".
 */
export function useVowelMarksOffer(
  eligible: boolean,
  userId: string | null | undefined,
  courseCode: string | null | undefined,
): { state: VowelMarksOfferState; answer: (turnOff: boolean) => void } {
  const [decided, setDecided] = useState<{ key: string; show: boolean } | null>(null);
  const key = eligible && userId && courseCode ? `${userId}/${courseCode}` : null;

  useEffect(() => {
    if (!key || !userId || !courseCode) return;
    let cancelled = false;
    const timeout = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), OFFER_LOOKUP_TIMEOUT_MS));
    void Promise.race([vowelMarksOfferAnswered(userId, courseCode), timeout]).then((answered) => {
      if (!cancelled) setDecided((current) => current ?? { key, show: answered === false });
    });
    return () => {
      cancelled = true;
    };
  }, [key, userId, courseCode]);

  const answer = useCallback(
    (turnOff: boolean) => {
      if (!userId || !courseCode || !key) return;
      setDecided({ key, show: false });
      void answerVowelMarksOffer(userId, courseCode, turnOff);
    },
    [userId, courseCode, key],
  );

  const state: VowelMarksOfferState = !key ? "none" : decided?.key !== key ? "deciding" : decided.show ? "show" : "none";
  return { state, answer };
}
