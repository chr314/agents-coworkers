import { LINK_ROUTES } from '@agents-coworkers/core/links';
import '@fontsource/jersey-10/400.css';
import '../styles/base.css';
import './app.css';
import { QueryClient, QueryClientProvider } from '@tanstack/preact-query';
import { type ComponentType, render } from 'preact';
import { ErrorBoundary, LocationProvider, lazy, Route, Router } from 'preact-iso';
import { ApiError } from '../api';
import { Toasts } from '../ui';
import { Shell } from './shell';

// The frame is part of the lazy page, not around it: the router waits for a lazy route's own component only.
const framed = (load: () => Promise<{ default: ComponentType }>) =>
  lazy(() =>
    load().then(({ default: Page }) => (props: object) => (
      <Shell>
        <Page {...props} />
      </Shell>
    )),
  );

const pages = {
  landing: framed(() => import('./pages/landing')),
  signIn: framed(() => import('./pages/signin')),
  connect: framed(() => import('./pages/connect')),
  join: framed(() => import('./pages/join')),
  mySettings: framed(() => import('./pages/my-settings')),
  officeSettings: framed(() => import('./pages/office-settings')),
  roomEditor: framed(() => import('./pages/room-editor')),
  admin: framed(() => import('./pages/admin')),
  docs: framed(() => import('./pages/docs')),
  notFound: framed(() => import('./pages/not-found')),
  office: lazy(() => import('./pages/office')),
};

const queries = new QueryClient({
  defaultOptions: {
    queries: {
      // A refusal will not change by asking again.
      retry: (count, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 2,
      refetchOnWindowFocus: false,
    },
  },
});

function App() {
  return (
    <QueryClientProvider client={queries}>
      <LocationProvider>
        <ErrorBoundary onError={(e) => console.error(e)}>
          <Router>
            <Route path="/" component={pages.landing} />
            <Route path="/new" component={pages.landing} />
            <Route path={LINK_ROUTES.signIn} component={pages.signIn} />
            <Route path={LINK_ROUTES.connect} component={pages.connect} />
            <Route path="/settings" component={pages.mySettings} />
            <Route path="/admin" component={pages.admin} />
            <Route path="/docs" component={pages.docs} />
            <Route path="/docs/:page" component={pages.docs} />
            <Route path={LINK_ROUTES.join} component={pages.join} />
            <Route path="/:slug/settings" component={pages.officeSettings} />
            <Route path="/:slug/room" component={pages.roomEditor} />
            <Route path="/:slug" component={pages.office} />
            <Route default component={pages.notFound} />
          </Router>
        </ErrorBoundary>
      </LocationProvider>
      <Toasts />
    </QueryClientProvider>
  );
}

render(<App />, document.getElementById('app')!);
