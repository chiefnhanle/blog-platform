import { useRef } from "react";
import { Link } from "react-router";
import { SITE } from "../../shared/site";
import { BulgeFilter, LETTERING_GLOSS, useFontSize } from "./Wordmark";

/** Links at the bottom of every page, lettered like "Lamb". */
const LINKS = [
  { label: "Shop", href: SITE.shop, external: true },
];

export function SiteNav() {
  const nav = useRef<HTMLElement>(null);
  const em = useFontSize(nav);
  return (
    <nav ref={nav} className="site-nav" aria-label="Site">
      <Link to="/echoof" aria-label="Work">
        <Lettering text="Work" />
      </Link>
      <Link to="/about" aria-label="About">
        <Lettering text="About" />
      </Link>
      <Link to="/contact" aria-label="Contact">
        <Lettering text="Contact" />
      </Link>
      {LINKS.map((l) => (
        <a key={l.label} aria-label={l.label} href={l.href} {...(l.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
          <Lettering text={l.label} />
        </a>
      ))}
      <BulgeFilter id="nav-bulge" em={em} gloss={LETTERING_GLOSS} />
    </nav>
  );
}

/**
 * Letters in dark metal, swollen like "Echo of" (BulgeFilter). Dark enough to read on the
 * darkest the moving silver gets (styles.css). The text it's in picks the filter for its size.
 */
export function Lettering({ text }: { text: string }) {
  return (
    <span className="splash-lamb">
      <span className="splash-lamb-face">{text}</span>
    </span>
  );
}
