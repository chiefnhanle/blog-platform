import { useEffect } from "react";
import { Link } from "react-router";
import { LiquidMetal } from "../components/LiquidMetal";
import { SiteNav } from "../components/SiteNav";
import { useWordmark } from "../components/Wordmark";

const GALLERY_URL = "/gallery";
const ART_URL = "/lamb";

// ---------------------------------------------------------------- page

/** The landing page: "Echo of Lamb" filling the screen, gallery photos flickering inside "Echo of". */
export function Splash() {
  const { echo, lamb, support } = useWordmark();

  // Silver page background, including overscroll, only while this page is up
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("splash-page");
    const title = document.title;
    document.title = "Echo of Lamb";
    return () => {
      root.classList.remove("splash-page");
      document.title = title;
    };
  }, []);

  return (
    <div className="splash">
      <LiquidMetal />
      <main className="splash-main">
        <h1 className="splash-headline">
          <Link to={GALLERY_URL} className="splash-echo" aria-label="Echo of: open the gallery">
            {echo}
          </Link>
          <Link to={ART_URL} className="splash-echo" aria-label="Lamb: open the art page">
            {lamb}
          </Link>
        </h1>
      </main>

      <SiteNav />

      {support}
    </div>
  );
}
