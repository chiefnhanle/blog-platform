import { useEffect } from "react";
import { pageTitle } from "../shared/site";

/**
 * Keeps the tab's title right as visitors move between pages. The Worker writes the same title
 * into the page first (src/worker/seo.ts), from the same pageTitle, so search engines see it too.
 * No title = the landing page's.
 */
export function usePageTitle(title?: string | null) {
  useEffect(() => {
    if (title === null) return; // not known yet: keep what's there
    document.title = pageTitle(title);
  }, [title]);
}
