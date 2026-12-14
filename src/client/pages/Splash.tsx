import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { LiquidMetal } from "../components/LiquidMetal";
import { SiteNav } from "../components/SiteNav";
import { useWordmark } from "../components/Wordmark";

const GALLERY_URL = "/echoof";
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
          <SinkLink to={GALLERY_URL} label="Echo of: open the gallery">
            {echo}
          </SinkLink>
          <SinkLink to={ART_URL} label="Lamb: open the art page">
            {lamb}
          </SinkLink>
        </h1>
      </main>

      <SiteNav />

      {support}
    </div>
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
