import { useEffect, useRef, useState } from "react";

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id: string) => void;
      remove: (id: string) => void;
    };
  }
}

/** Failed checks before the widget is shown, so the visitor can tick its box */
const SHOW_AFTER = 2;
/** ...and before the visitor is told. Turnstile tries again by itself, about every 8 seconds. */
const TELL_AFTER = 4;
const WAIT_MS = 45_000;

/** Mistakes in our setup, which trying again can't fix. 1106xx are timeouts, which it can. */
const isPermanent = (code: string) => /^(110(?!6)|400)/.test(code);

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/** Fetches Turnstile the first time a form needs it, so pages without one don't load it. */
function loadScript() {
  if (window.turnstile || document.querySelector(`script[src="${SCRIPT}"]`)) return;
  const script = document.createElement("script");
  script.src = SCRIPT;
  script.async = true;
  document.head.appendChild(script);
}

/** The invisible bot check; put `ref` on an empty div in the form. */
export function useTurnstile(siteKey: string) {
  const ref = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const token = useRef<string | null>(null);
  const failures = useRef(0);
  const failed = useRef(false); // the same as `failure`, for getToken
  const [failure, setFailureText] = useState<string | null>(null);
  const setFailure = (text: string | null) => {
    failed.current = text !== null;
    setFailureText(text);
  };

  useEffect(() => {
    let timer = 0;
    let tries = 0;
    loadScript();

    const render = (visible: boolean) => {
      const el = ref.current;
      if (!el || !window.turnstile) return;
      if (widget.current) window.turnstile.remove(widget.current);
      widget.current = window.turnstile.render(el, {
        sitekey: siteKey,
        // Invisible unless Cloudflare needs the visitor to click something.
        // Cloudflare's test keys (1x…/2x…/3x…, used on localhost) stay visible for debugging.
        appearance: visible || /^[123]x/.test(siteKey) ? "always" : "interaction-only",
        theme: "light", // post pages are silver in dark mode too
        size: el.clientWidth < 300 ? "compact" : "flexible", // flexible is at least 300px wide
        callback: (t: string) => {
          token.current = t;
          failures.current = 0;
          setFailure(null);
        },
        "expired-callback": () => (token.current = null),
        "timeout-callback": () => (token.current = null),
        "unsupported-callback": () => setFailure("This browser isn't supported by the bot check."),
        "error-callback": (code: string | number) => {
          token.current = null;
          failures.current++;
          if (isPermanent(String(code))) setFailure(`The bot check isn't working (error ${code}).`);
          else if (failures.current === SHOW_AFTER) timer = window.setTimeout(() => render(true)); // not from inside its own callback
          else if (failures.current >= TELL_AFTER)
            setFailure(`The bot check didn't pass (error ${code}). Please try again. If it keeps happening, turn off any ad blocker or VPN, or use another browser.`);
          return true; // handled; don't throw in the console
        },
      });
    };

    const mount = () => {
      if (window.turnstile) return render(false);
      // Script still loading, or blocked (ad blockers sometimes block challenges.cloudflare.com)
      if (++tries > 50) return setFailure("The bot check couldn't load. Disable content blockers for this site and reload.");
      timer = window.setTimeout(mount, 200);
    };
    mount();

    return () => {
      clearTimeout(timer);
      if (widget.current) window.turnstile?.remove(widget.current);
      widget.current = null;
    };
  }, [siteKey]);

  const reset = () => {
    token.current = null;
    failures.current = 0;
    setFailure(null);
    if (widget.current) window.turnstile?.reset(widget.current);
  };

  /** Resolves with a token once the background check passes. After a failure it starts a new check. */
  const getToken = async (): Promise<string | null> => {
    if (failed.current && widget.current) reset();
    for (let waited = 0; waited < WAIT_MS && !token.current && !failed.current; waited += 250) {
      await new Promise((r) => setTimeout(r, 250));
    }
    return token.current;
  };

  return { ref, failure, reset, getToken };
}
