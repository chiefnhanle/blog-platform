import { useEffect, useState } from "react";
import { Icon, type IconName } from "./ui";

/**
 * Floating owner controls, bottom center: new post, settings, sign out.
 * Small and translucent, slides away while scrolling down so it stays out of the photos' way.
 * Only rendered for the signed-in owner; visitors never see it.
 */
export function OwnerBar({ onCompose, onSettings, onLogout }: { onCompose: () => void; onSettings: () => void; onLogout: () => void }) {
  const hidden = useHideOnScrollDown();
  return (
    <nav
      aria-label="Owner controls"
      className={`fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-full border border-line/60 bg-card/60 p-1 backdrop-blur-md transition-[translate,opacity] duration-300 ${
        hidden ? "pointer-events-none translate-y-[150%] opacity-0" : "opacity-80 hover:opacity-100"
      }`}
    >
      <BarButton icon="plus" label="New post" onClick={onCompose} primary />
      <BarButton icon="settings" label="Settings" onClick={onSettings} />
      <BarButton icon="logout" label="Sign out" onClick={onLogout} />
    </nav>
  );
}

function BarButton({ icon, label, onClick, primary }: { icon: IconName; label: string; onClick: () => void; primary?: boolean }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`flex size-8 items-center justify-center rounded-full ${primary ? "bg-fg/90 text-bg" : "bg-line/60 text-muted hover:text-fg"}`}
    >
      <Icon name={icon} size={16} />
    </button>
  );
}

/** True while scrolling down past the top; false when scrolling up or near the top. */
function useHideOnScrollDown() {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (Math.abs(y - lastY) < 8) return; // ignore jitter
      setHidden(y > lastY && y > 120);
      lastY = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return hidden;
}
