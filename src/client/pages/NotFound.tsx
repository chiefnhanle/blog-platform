import { PAGE_TITLES } from "../../shared/site";
import { SilverTitle } from "../components/SilverTitle";
import { HomeLink } from "../components/Wordmark";
import { usePageTitle } from "../title";

/** Any address the site doesn't have. The Worker sends it with a 404, so search engines drop it. */
export function NotFound() {
  usePageTitle(PAGE_TITLES.notFound);
  return (
    <>
      <div className="mb-8 flex justify-center">
        <HomeLink />
      </div>
      <SilverTitle text={PAGE_TITLES.notFound} />
      <p className="py-6 text-muted">There's no page at this address.</p>
    </>
  );
}
