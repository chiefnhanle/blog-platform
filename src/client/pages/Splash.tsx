import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { SITE } from "../../shared/site";
import { LiquidMetal } from "../components/LiquidMetal";
import { Lettering, SiteNav } from "../components/SiteNav";
import { BulgeFilter, LETTERING_GLOSS, useFontSize, useWordmark } from "../components/Wordmark";
import { usePageTitle } from "../title";

const GALLERY_URL = "/echoof";
const ART_URL = "/lamb";

// ---------------------------------------------------------------- page

/** The landing page: "Echo of Lamb" filling the screen, gallery photos flickering inside "Echo of". */
export function Splash() {
  const { echo, lamb, support } = useWordmark();

  usePageTitle();

  // Silver page background, including overscroll, only while this page is up
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("splash-page");
    return () => root.classList.remove("splash-page");
  }, []);

  return (
    <div className="splash">
      <LiquidMetal />
      <main className="splash-main">
        <h1 className="splash-headline">
          <SinkLink to={GALLERY_URL} label="Echo of: open the gallery">
            {echo}
          </SinkLink>
          <SinkLink to={ART_URL} label="Lamb: open the art page">
            {lamb}
          </SinkLink>
        </h1>
      </main>

      <SiteNav />
      <Credit />

      {support}
    </div>
  );
}

/** "Design by Kate Agnew" in the bottom right corner, lettered like the links at the bottom. */
function Credit() {
  const credit = useRef<HTMLParagraphElement>(null);
  const em = useFontSize(credit);
  return (
    <p ref={credit} className="splash-credit">
      <Lettering text={SITE.credit} />
      <BulgeFilter id="credit-bulge" em={em} gloss={LETTERING_GLOSS} />
    </p>
  );
}

/** How long a tapped word stays sunk before the page changes: about the sink's own transition. */
const TAP_SINK_MS = 280;

/**
 * A headline word. With a mouse it sinks on hover (styles.css); with touch, which has no
 * hover, it sinks while the finger is down and, once tapped, waits a moment before the page changes
 * so the sink can be seen.
 */
function SinkLink({ to, label, children }: { to: string; label: string; children: ReactNode }) {
  const navigate = useNavigate();
  const [pressed, setPressed] = useState(false);
  const touch = useRef(false);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <Link
      to={to}
      aria-label={label}
      className={`splash-echo ${pressed ? "is-pressed" : ""}`}
      onPointerDown={(e) => {
        touch.current = e.pointerType !== "mouse";
        if (touch.current) setPressed(true);
      }}
      onPointerCancel={() => setPressed(false)} // the finger scrolled instead
      onPointerLeave={() => setPressed(false)} // a tap sinks it again straight after, in onClick
      onClick={(e) => {
        if (!touch.current || e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        setPressed(true);
        timer.current = window.setTimeout(() => navigate(to), TAP_SINK_MS);
      }}
    >
      {children}
    </Link>
  );
}
