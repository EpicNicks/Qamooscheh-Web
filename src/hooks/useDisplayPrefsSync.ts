// Pulls the lesson reading aids (lib/displayPrefsSync.ts) when the active
// course changes and when the tab comes back, which also sends anything a
// change made offline couldn't. Mounted once, in AppShell.
import { useEffect } from "react";
import { useAuth } from "../auth/useAuth";
import { syncDisplayPrefs } from "../lib/displayPrefsSync";
import { useBootstrap } from "./useBootstrap";

export function useDisplayPrefsSync(): void {
  const { userId } = useAuth();
  const courseCode = useBootstrap().data?.course?.code ?? null;

  useEffect(() => {
    if (!userId || !courseCode) return;
    const uid = userId;
    const code = courseCode;
    void syncDisplayPrefs(uid, code);
    function handleVisible() {
      if (document.visibilityState === "visible") void syncDisplayPrefs(uid, code);
    }
    function handleOnline() {
      void syncDisplayPrefs(uid, code);
    }
    document.addEventListener("visibilitychange", handleVisible);
    window.addEventListener("online", handleOnline);
    return () => {
      document.removeEventListener("visibilitychange", handleVisible);
      window.removeEventListener("online", handleOnline);
    };
  }, [userId, courseCode]);
}
