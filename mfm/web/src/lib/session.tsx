import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, getSession, onSession, refreshSession, setSession, type Session } from "./http";

export type SessionStatus = "loading" | "signed_in" | "signed_out" | "expired";

interface SessionContextValue {
  status: SessionStatus;
  session: Session | null;
  /** Permission check for UI only (the API decides). Mirrors Core's wildcard matching. */
  can: (action: string, resource: string) => boolean;
  signIn: (email: string, password: string, organizationId?: string) => Promise<{ chooseOrganization: { organizationId: string; name: string; slug: string }[] } | null>;
  signOut: () => Promise<void>;
  switchOrganization: (organizationId: string) => Promise<void>;
}

const Ctx = createContext<SessionContextValue | null>(null);

function matches(held: string, action: string, resource: string) {
  const [a, r] = held.split(":", 2);
  return (a === "*" || a === action) && (r === "*" || r === resource);
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setLocal] = useState<Session | null>(getSession());
  const [status, setStatus] = useState<SessionStatus>(getSession() ? "signed_in" : "loading");

  useEffect(() => {
    const off = onSession((s, reason) => {
      setLocal(s);
      setStatus(s ? "signed_in" : reason === "expired" ? "expired" : "signed_out");
    });
    // On load, try to resume from the httpOnly cookie. No cookie or an expired one: signed out.
    if (!getSession()) void refreshSession().then((s) => !s && setStatus((st) => (st === "loading" ? "signed_out" : st)));
    return () => {
      off();
    };
  }, []);

  const signIn = useCallback<SessionContextValue["signIn"]>(async (email, password, organizationId) => {
    const res = await api<Session | { chooseOrganization: true; organizations: { organizationId: string; name: string; slug: string }[] }>("/mfm/auth/sign-in", {
      method: "POST",
      anonymous: true,
      body: { email, password, ...(organizationId ? { organizationId } : {}) },
    });
    if ("chooseOrganization" in res) return { chooseOrganization: res.organizations };
    setSession(res);
    return null;
  }, []);

  const signOut = useCallback(async () => {
    await api("/mfm/auth/sign-out", { method: "POST", anonymous: true, csrf: true }).catch(() => undefined);
    setSession(null, "signed_out");
  }, []);

  const switchOrganization = useCallback(async (organizationId: string) => {
    await refreshSession(organizationId);
  }, []);

  const value = useMemo<SessionContextValue>(
    () => ({
      status,
      session,
      can: (action, resource) => !!session?.permissions.some((p) => matches(p, action, resource)),
      signIn,
      signOut,
      switchOrganization,
    }),
    [status, session, signIn, signOut, switchOrganization],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSession outside SessionProvider");
  return v;
}
