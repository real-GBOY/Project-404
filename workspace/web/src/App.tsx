import { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './lib/auth';
import SignIn from './views/SignIn';
import Invite from './views/Invite';
import Approve from './views/Approve';
import ErrorBoundary from './components/ErrorBoundary';
import Cursor from './components/motion/Cursor';
import { Curtain } from './components/motion/Motion';
import { useHashPath } from './components/AppShell';
import InternalApp from './internal/InternalApp';
import ClientApp from './client/ClientApp';
import { api } from './lib/api';
import type { Ctx } from './lib/types';

/**
 * Decide which experience this person gets. An invitation link opens the activation page whether or not someone
 * is signed in. Otherwise the server says who the caller is: AURIC admins and team members get the internal app,
 * client users get their company's portal.
 */
function Gate() {
  const { session, signOut } = useAuth();
  const path = useHashPath();
  const orgId = session?.organizationId ?? null;
  // Who is signed in, not the session object: a renewed access token (every few minutes) must not reload the app
  // and throw away what the person is doing. Only a different person or organization does.
  const userId = session?.user.id ?? null;
  const [who, setWho] = useState<{ ctx: Ctx; permissions: string[]; userId: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const inviting = path[0] === 'invite' && !!path[1];
  const approving = path[0] === 'approve' && !!path[1];

  useEffect(() => {
    if (!userId || inviting) return;
    let live = true;
    setWho(null);
    setFailed(false);
    Promise.all([api<Ctx>('/workspace/context'), api<{ permissions: string[] }>('/me')])
      .then(([ctx, me]) => live && setWho({ ctx, permissions: me.permissions, userId }))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [userId, orgId, tick, inviting]);

  // Roles can change while someone is signed in: refresh what they may do when they come back to the tab, quietly
  // (the screen stays as it is unless their role or permissions actually changed).
  useEffect(() => {
    if (!userId || inviting) return;
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      Promise.all([api<Ctx>('/workspace/context'), api<{ permissions: string[] }>('/me')])
        .then(([ctx, me]) =>
          setWho((prev) => {
            if (!prev || prev.userId !== userId) return prev;
            const same = prev.ctx.role === ctx.role && prev.ctx.organizationId === ctx.organizationId && prev.permissions.join() === [...me.permissions].join();
            return same ? prev : { ctx, permissions: me.permissions, userId };
          }),
        )
        .catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [userId, inviting]);

  if (inviting) return <Invite token={path[1]!} />;
  // An approval link works without signing in (and whoever is signed in on this browser).
  if (approving) return <Approve token={path[1]!} />;
  if (!session) return <SignIn />;
  if (failed) {
    return (
      <main className="grid min-h-screen place-items-center px-5 text-center">
        <div className="flex max-w-[360px] flex-col items-center gap-4">
          <p className="copy">We could not open your workspace.</p>
          <div className="flex gap-2">
            <button className="btn btn-gold" onClick={() => setTick((t) => t + 1)}>Try again</button>
            <button className="btn btn-line" onClick={() => void signOut()}>Sign out</button>
          </div>
        </div>
      </main>
    );
  }
  // Never render one person's screens with another person's session (e.g. right after switching accounts).
  if (!who || who.userId !== session.user.id) {
    return (
      <main className="grid min-h-screen place-items-center">
        <p className="lab" role="status">Opening your workspace…</p>
      </main>
    );
  }
  if (who.ctx.role === 'client') return <ClientApp key={`${who.userId}:${who.ctx.organizationId}`} ctx={who.ctx} permissions={who.permissions} />;
  return <InternalApp key={`${who.userId}:${who.ctx.organizationId}`} ctx={who.ctx} permissions={who.permissions} />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <Curtain />
      <Cursor />
      <AuthProvider>
        <Gate />
      </AuthProvider>
    </ErrorBoundary>
  );
}
