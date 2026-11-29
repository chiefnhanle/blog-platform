import { Link, Outlet, useNavigate } from "react-router";
import { api } from "../api";
import { useProfile } from "../profile";

export function Layout() {
  const { profile, refresh } = useProfile();
  const navigate = useNavigate();

  const logout = async () => {
    await api.logout();
    await refresh();
    navigate("/");
  };

  const link = "text-muted underline-offset-4 hover:text-fg hover:underline";

  return (
    <div className="mx-auto min-h-screen max-w-[680px] px-4 py-6 sm:py-10">
      <main>
        <Outlet />
      </main>
      <footer className="mt-12 flex justify-center gap-4 border-t border-line pt-6 text-sm">
        <Link to="/" className={link}>
          Home
        </Link>
        {profile?.isAdmin ? (
          <>
            <Link to="/settings" className={link}>
              Settings
            </Link>
            <button onClick={logout} className={link}>
              Sign out
            </button>
          </>
        ) : (
          <Link to="/login" className={link}>
            Sign in
          </Link>
        )}
      </footer>
    </div>
  );
}
