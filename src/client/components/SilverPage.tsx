import { useLayoutEffect } from "react";
import { LiquidMetal } from "./LiquidMetal";

/** Liquid metal background and silver colours (styles.css), only while the page rendering this is up. */
export function SilverPage() {
  // Before paint, so there's no white flash
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.add("silver-page");
    return () => root.classList.remove("silver-page");
  }, []);
  return <LiquidMetal />;
}
