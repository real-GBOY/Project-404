import { useEffect } from 'react';
import Shell from './components/Shell';
import { View } from './components/ui';
import { StoreProvider, useRoute, type Route } from './lib/store';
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
  // Views keep their own sheets open via the URL, so only the section (not the open item) re-keys the page.
  const key = route.view === 'project' ? `project-${route.id}` : route.view;

  useEffect(() => {
    document.title = `${TITLES[route.view]} · AURIC Workspace`;
  }, [route.view]);
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [key]);

  return (
    <Shell route={route}>
      <View k={key}>
        <Screen route={route} />
      </View>
    </Shell>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <Routed />
    </StoreProvider>
  );
}
