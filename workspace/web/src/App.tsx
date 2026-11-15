import { useEffect } from 'react';
import Shell from './components/Shell';
import { View } from './components/ui';
import { StoreProvider, useRoute, useStore, type Route } from './lib/store';
import { AuthProvider, useAuth } from './lib/auth';
import SignIn from './views/SignIn';
import Overview from './views/Overview';
import { ProjectDetail, ProjectList } from './views/Projects';
import Requests from './views/Requests';
import Deliverables from './views/Deliverables';
import Messages from './views/Messages';

const TITLES: Record<Route['view'], string> = {
  overview: 'Overview',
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

function Gate() {
  const { session } = useAuth();
  if (!session) return <SignIn />;
  return (
    <StoreProvider>
      <Routed />
    </StoreProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Gate />
    </AuthProvider>
  );
}
