import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Content artifacts and most session state are immutable-per-version
      // or explicitly re-fetched after a mutation — no need for aggressive
      // background refetching by default.
      staleTime: 30_000,
      retry: 1,
    },
  },
});

// Course content is read cache-first from Cache Storage (lib/contentCache.ts),
// and downloaded ahead of time when the learner chooses (lib/offlineDownload.ts),
// so a content query must still run while the browser says it is offline: it
// tries once, and only its retries wait for the connection.
queryClient.setQueryDefaults(["content"], { networkMode: "offlineFirst" });
