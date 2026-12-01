import { useRef } from "react";
import { Lettering } from "./SiteNav";
import { BulgeFilter, useFontSize } from "./Wordmark";

/** A page's heading, lettered like "Lamb" and the links at the bottom. */
export function SilverTitle({ text, className = "" }: { text: string; className?: string }) {
  const title = useRef<HTMLHeadingElement>(null);
  const em = useFontSize(title);
  // The lettering draws the word twice: aria-label keeps it from being read twice
  return (
    <h1 ref={title} aria-label={text} className={`silver-title w-fit text-2xl font-bold ${className}`}>
      <Lettering text={text} />
      <BulgeFilter id="title-bulge" em={em} />
    </h1>
  );
}
