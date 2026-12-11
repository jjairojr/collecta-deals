"use client";

import { useSyncExternalStore } from "react";

// Filter/sort/page state lives in the URL so any view is shareable. Reads go
// through useSyncExternalStore on location.search (instead of useSearchParams,
// which would force a Suspense/CSR bailout on the statically generated pages
// and drop the grid from their HTML); writes are shallow history updates
// announced via a custom event.
const QUERY_EVENT = "collecta:query";

function subscribeQuery(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  window.addEventListener(QUERY_EVENT, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(QUERY_EVENT, onChange);
  };
}

export function useUrlQuery(): string {
  return useSyncExternalStore(
    subscribeQuery,
    () => window.location.search,
    () => "",
  );
}

export function announceQuery(): void {
  window.dispatchEvent(new Event(QUERY_EVENT));
}
