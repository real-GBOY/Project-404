import { useEffect, useState } from 'react';
import Shell from './components/Shell';
import { View } from './components/ui';
import { StoreProvider, useRoute, useStore, type Route } from './lib/store';
import { AuthProvider, useAuth } from './lib/auth';
import SignIn from './views/SignIn';
import ErrorBoundary from './components/ErrorBoundary';
import Cursor from './components/motion/Cursor';
import { Curtain } from './components/motion/Motion';
import InternalApp from './internal/InternalApp';
import { api } from './lib/api';
import type { Ctx } from './internal/kit';
import Overview from './views/Overview';
import { ProjectDetail, ProjectList } from './views/Projects';
import Requests from './views/Requests';
import Deliverables from './views/Deliverables';
import Messages from './views/Messages';
import SunView from './views/SunView';

const TITLES: Record<Route['view'], string> = {
  overview: 'Overview',
  sun: 'Sun View',
  projects: 'Projects',
  project: 'Project',
  requests: 'Requests',
  deliverables: 'Deliverables',
  messages: 'Messages',
};

function Screen({ route }: { route: Route }) {
  switch (route.view) {
    case 'overview':
      return <Overview />;
    case 'sun':
      return <SunView />;
    case 'projects':
      return <ProjectList />;
    case 'project':
      return <ProjectDetail id={route.id} tab={route.tab} />;
    case 'requests':
      return <Requests id={route.id} compose={route.compose} project={route.project} />;
    case 'deliverables':
      return <Deliverables id={route.id} />;
    case 'messages':
      return <Messages id={route.id} />;
  }
}

function Routed() {
  const route = useRoute();
  const { s, reload } = useStore();
  // Views keep their own sheets open via the URL, so only the section (not the open item) re-keys the page.
  const key = route.view === 'project' ? `project-${route.id}` : route.view;

  useEffect(() => {
    document.title = `${TITLES[route.view]} · AURIC Workspace`;
  }, [route.view]);
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [key]);

  if (s.load !== 'ready') {
    return (
      <main className="grid min-h-screen place-items-center px-5 text-center">
        {s.load === 'loading' ? (
          <p className="lab" role="status">Loading your workspace…</p>
        ) : (
          <div className="flex max-w-[360px] flex-col items-center gap-4">
            <p className="copy">{s.error ?? 'We could not load your workspace.'}</p>
            <button className="btn btn-gold" onClick={() => void reload()}>Try again</button>
          </div>
        )}
      </main>
    );
  }

  return (
    <Shell route={route}>
      <View k={key}>
        <Screen route={route} />
      </View>
    </Shell>
  );
}

/** Decide which experience this person gets: AURIC staff see the internal portal, everyone else the client portal. */
function Gate() {
  const { session, signOut } = useAuth();
  const orgId = session?.organizationId ?? null;
  const [who, setWho] = useState<{ ctx: Ctx; permissions: string[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!session) return;
    let live = true;
    setWho(null);
    setFailed(false);
    Promise.all([api<Ctx>('/workspace/context'), api<{ permissions: string[] }>('/me')])
      .then(([ctx, me]) => live && setWho({ ctx, permissions: me.permissions }))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [session, orgId, tick]);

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
  if (!who) {
    return (
      <main className="grid min-h-screen place-items-center">
        <p className="lab" role="status">Opening your workspace…</p>
      </main>
    );
  }
  if (who.ctx.isStaff) return <InternalApp key={who.ctx.organizationId} ctx={who.ctx} permissions={who.permissions} />;
  return (
    <StoreProvider>
      <Routed />
    </StoreProvider>
  );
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
