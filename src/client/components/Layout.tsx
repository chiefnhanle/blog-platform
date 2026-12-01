import { useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router";
import type { Post } from "../../shared/types";
import { api } from "../api";
import { useProfile } from "../profile";
import { Composer } from "./Composer";
import { OwnerBar } from "./OwnerBar";
import { SilverPage } from "./SilverPage";
import { SilverTitle } from "./SilverTitle";
import { SiteNav } from "./SiteNav";
import { Icon } from "./ui";

export function Layout() {
  const { profile, refresh } = useProfile();
  const navigate = useNavigate();
  const location = useLocation();
  const [composing, setComposing] = useState(false);

  const logout = async () => {
    await api.logout();
    await refresh();
    navigate("/echoof");
  };

  const posted = (post: Post) => {
    setComposing(false);
    refresh(); // post count
    // Show the new post in the feed (the gallery tab is the default)
    navigate("/echoof?view=feed");
    // Home listens for this and puts the post at the top of the feed
    setTimeout(() => window.dispatchEvent(new CustomEvent("post-created", { detail: post })), 0);
  };

  // A post page on desktop puts comments beside the photo, so it needs more room
  const wide = location.pathname.startsWith("/posts/");
  // The gallery and feed fill the window on a computer: 4rem in from the left, up to
  // the timeline on the right (14rem kept for it on xl), at most 1600px wide
  // and centred once the window is wider than that.
  const gallery = location.pathname === "/echoof"; // both tabs
  const width = gallery
    ? "lg:mx-16 lg:max-w-none xl:mr-56 xl:ml-[max(4rem,calc((100vw_-_1600px_-_14rem)/2))] xl:max-w-[1600px]"
    : wide
      ? "lg:max-w-[1120px] lg:h-full"
      : "";
  // Keeps the links clear of the floating owner bar
  const bottom = profile?.isAdmin ? "pb-20" : "pb-6 sm:pb-8";

  return (
    // A post page on desktop is exactly one window tall: its columns scroll, not the page
    <div className={`flex min-h-dvh flex-col ${wide ? "lg:h-dvh lg:min-h-0" : ""} ${bottom}`}>
      <SilverPage />
      {/* Takes up the spare height, so the links sit at the bottom of the window when the page is short */}
      <div className="min-h-0 flex-1">
        <div className={`mx-auto flex max-w-[680px] flex-col px-4 ${width}`}>
          <div className="h-6 shrink-0 sm:h-10" />
          <main className={`flex-1 ${wide ? "lg:flex lg:min-h-0 lg:flex-col" : ""}`}>
            <Outlet />
          </main>
        </div>
      </div>
      {/* Outside the column above, so they're centred in the window even when it makes room for the timeline */}
      <SiteNav />

      {profile?.isAdmin && !composing && <OwnerBar onCompose={() => setComposing(true)} onSettings={() => navigate("/settings")} onLogout={logout} />}

      {composing && profile?.isAdmin && (
        <Sheet onClose={() => setComposing(false)}>
          <Composer profile={profile} onPosted={posted} />
        </Sheet>
      )}
    </div>
  );
}

/** Centered dialog on desktop, bottom sheet on phones. Closes on Esc or backdrop tap. */
function Sheet({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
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

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 sm:items-start sm:pt-[12vh]" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="New post"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90dvh] w-full overflow-y-auto rounded-t-2xl bg-bg p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:max-w-[560px] sm:rounded-2xl"
      >
        <div className="mb-2 flex items-center justify-between px-1">
          <SilverTitle as="h2" text="New post" className="text-lg" />
          <button onClick={onClose} aria-label="Close" className="chrome-button p-2">
            <Icon name="close" size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

