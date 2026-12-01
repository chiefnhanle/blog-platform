import { useEffect } from "react";
import { createPortal } from "react-dom";
import { SilverTitle } from "./SilverTitle";
import { Icon } from "./ui";

/** Centered dialog on desktop, bottom sheet on phones. Closes on Esc or backdrop tap. */
export function Sheet({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden"; // no background scroll
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  // In the body, as it can be opened from inside a column that scrolls by itself
  return createPortal(
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 sm:items-start sm:pt-[12vh]" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90dvh] w-full overflow-y-auto rounded-t-2xl bg-bg p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:max-h-[84dvh] sm:max-w-[560px] sm:rounded-2xl"
      >
        <div className="mb-2 flex items-center justify-between px-1">
          <SilverTitle as="h2" text={title} className="text-lg" />
          <button onClick={onClose} aria-label="Close" className="chrome-button p-2">
            <Icon name="close" size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
