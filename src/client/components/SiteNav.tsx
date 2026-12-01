import { Link } from "react-router";

/** Links at the bottom of every page. Swap in the real destination for Shop. */
const LINKS = [
  { label: "Shop ↗", href: "#shop", external: true },
];

export function SiteNav() {
  return (
    <nav className="site-nav" aria-label="Site">
      <Link to="/about">About</Link>
      <Link to="/contact">Contact</Link>
      {LINKS.map((l) => (
        <a key={l.label} href={l.href} {...(l.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
          {l.label}
        </a>
      ))}
    </nav>
  );
}
