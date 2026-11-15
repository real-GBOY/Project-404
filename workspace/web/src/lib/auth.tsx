import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { ApiError, login as apiLogin, logout as apiLogout, onSessionChange, readSession, writeSession, type Membership, type Session } from './api';
import { resetRegistries } from './data';

type AuthState = {
  session: Session | null;
  /** Memberships to choose from when a person belongs to several organizations. */
  choices: { email: string; password: string; organizations: Membership[] } | null;
  signIn: (email: string, password: string, organizationId?: string) => Promise<string | null>;
  signOut: () => Promise<void>;
};

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(() => readSession());
  const [choices, setChoices] = useState<AuthState['choices']>(null);

  useEffect(() => {
    const off = onSessionChange(() => setSession(readSession()));
    return () => void off();
  }, []);

  /** Returns an error message to show, or null on success (or when a choice is needed). */
  const signIn = useCallback(async (email: string, password: string, organizationId?: string) => {
    try {
      const next = await apiLogin(email, password, organizationId);
      if (!next.organizationId) {
        if (next.organizations.length > 1) {
          setChoices({ email, password, organizations: next.organizations });
          return null;
        }
        return 'This account is not part of any workspace yet. Ask your AURIC contact for access.';
      }
      setChoices(null);
      window.dispatchEvent(new Event('auric:curtain'));
      writeSession(next);
      return null;
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 400)) return e.message;
      return 'We could not reach the workspace. Check your connection and try again.';
    }
  }, []);

  const signOut = useCallback(async () => {
    resetRegistries();
    setChoices(null);
    window.location.hash = '#/'; // the next person to sign in starts at home, not on the last person's page
    await apiLogout();
  }, []);

  return <Ctx.Provider value={{ session, choices, signIn, signOut }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth outside AuthProvider');
  return c;
}
