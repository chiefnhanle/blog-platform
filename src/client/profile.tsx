import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { Profile } from "../shared/types";
import { api } from "./api";

interface ProfileState {
  profile: Profile | null;
  refresh: () => Promise<void>;
}

const Ctx = createContext<ProfileState>({ profile: null, refresh: async () => {} });

export function ProfileProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const refresh = useCallback(async () => setProfile(await api.profile()), []);
  useEffect(() => {
    refresh().catch(console.error);
  }, [refresh]);
  useEffect(() => {
    if (profile) document.title = `${profile.displayName} (@${profile.handle})`;
  }, [profile]);
  return <Ctx.Provider value={{ profile, refresh }}>{children}</Ctx.Provider>;
}

export const useProfile = () => useContext(Ctx);
