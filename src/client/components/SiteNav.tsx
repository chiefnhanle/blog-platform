/** Links at the bottom of every page. Swap in the real destinations. */
const LINKS = [
  { label: "About", href: "#about" },
  { label: "Contact", href: "#contact" },
  { label: "Shop ↗", href: "#shop", external: true },
];

export function SiteNav() {
  return (
    <nav className="site-nav" aria-label="Site">
      {LINKS.map((l) => (
        <a key={l.label} href={l.href} {...(l.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
          {l.label}
        </a>
      ))}
    </nav>
  );
}
