import { type CSSProperties, useId, useRef } from "react";
import { Lettering } from "./SiteNav";
import { ReliefFilter, useFontSize } from "./Wordmark";

/** A heading, lettered like "Lamb" and the links at the bottom. */
export function SilverTitle({ text, as: Heading = "h1", className = "text-2xl" }: { text: string; as?: "h1" | "h2" | "span"; className?: string }) {
  const title = useRef<HTMLHeadingElement>(null);
  const em = useFontSize(title);
  const relief = useId(); // each title has its own filter, sized for its text
  const style = { "--relief": `url("#${relief}")` } as CSSProperties;
  // The lettering draws the word twice: aria-label keeps it from being read twice
  return (
    <Heading ref={title} aria-label={text} style={style} className={`silver-title w-fit font-bold ${className}`}>
      <Lettering text={text} />
      <ReliefFilter id={relief} em={em} />
    </Heading>
  );
}
