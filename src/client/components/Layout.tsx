import { useEffect, useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router";
import type { Post } from "../../shared/types";
import { api } from "../api";
import { useProfile } from "../profile";
import { Composer } from "./Composer";
import { Icon, type IconName } from "./ui";

function OwnerButton({ icon, label, to, onClick }: { icon: IconName; label: string; to?: string; onClick?: () => void }) {
  const cls = "rounded-full p-2.5 text-muted transition-colors hover:bg-card hover:text-fg";
  return to ? (
    <Link to={to} aria-label={label} title={label} className={cls}>
      <Icon name={icon} size={20} />
    </Link>
  ) : (
    <button onClick={onClick} aria-label={label} title={label} className={cls}>
      <Icon name={icon} size={20} />
    </button>
  );
}

export function Layout() {
  const { profile, refresh } = useProfile();
  const navigate = useNavigate();
  const location = useLocation();
  const [composing, setComposing] = useState(false);

  const logout = async () => {
    await api.logout();
    await refresh();
    navigate("/");
  };

  const posted = (post: Post) => {
    setComposing(false);
    refresh(); // post count
    if (location.pathname !== "/") navigate("/");
    // Home listens for this and puts the post at the top of the feed
    setTimeout(() => window.dispatchEvent(new CustomEvent("post-created", { detail: post })), 0);
  };

  return (
    <div className={`mx-auto min-h-screen max-w-[680px] px-4 ${profile?.isAdmin ? "pb-28" : "pb-10 sm:pb-16"}`}>
      {/* Owner-only controls. Visitors see nothing; sign in at /login directly. */}
      {profile?.isAdmin ? (
        <nav className="-mr-2 flex items-center justify-end gap-1 py-2">
          <OwnerButton icon="home" label="Home" to="/" />
          <OwnerButton icon="settings" label="Settings" to="/settings" />
          <OwnerButton icon="logout" label="Sign out" onClick={logout} />
        </nav>
      ) : (
        <div className="h-6 sm:h-10" />
      )}
      <main>
        <Outlet />
      </main>

      {/* Floating "new post" button, bottom center, owner only */}
      {profile?.isAdmin && !composing && (
        <button
          onClick={() => setComposing(true)}
          aria-label="New post"
          title="New post"
          className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-1/2 z-30 -translate-x-1/2 rounded-full bg-fg p-4 text-bg shadow-lg shadow-black/30"
        >
          <Icon name="plus" size={26} />
        </button>
      )}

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
          <h2 className="font-semibold">New post</h2>
          <button onClick={onClose} aria-label="Close" className="-mr-1 rounded-full p-2 text-muted hover:bg-card hover:text-fg">
            <Icon name="close" size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
