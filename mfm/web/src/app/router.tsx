import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter, Navigate, Outlet, useLocation } from "react-router-dom";
import { Spinner } from "@/components/ui/surface";
import { useSession } from "@/lib/session";
import { ForgotPasswordPage, NoAccessPage, ResetPasswordPage, VerifyEmailPage, SessionExpiredPage, SignInPage } from "@/features/auth/auth-pages";
import { AppShell } from "./shell";

const Overview = lazy(() => import("@/features/overview/overview-page"));
const ArticlesList = lazy(() => import("@/features/articles/articles-list"));
const ArticleEditor = lazy(() => import("@/features/articles/article-editor"));
const PagesList = lazy(() => import("@/features/pages/pages-list"));
const PageEditor = lazy(() => import("@/features/pages/page-editor"));
const Media = lazy(() => import("@/features/media/media-page"));
const Categories = lazy(() => import("@/features/taxonomy/taxonomy-page").then((m) => ({ default: m.CategoriesPage })));
const Tags = lazy(() => import("@/features/taxonomy/taxonomy-page").then((m) => ({ default: m.TagsPage })));
const Team = lazy(() => import("@/features/admin/team-page"));
const Roles = lazy(() => import("@/features/admin/roles-page"));
const Settings = lazy(() => import("@/features/admin/settings-page"));
const ActivityPage = lazy(() => import("@/features/insights/activity-page"));
const Analytics = lazy(() => import("@/features/insights/analytics-page"));

/** Only signed-in users get past here; the API is still the authority on every request. */
function RequireSession() {
  const { status } = useSession();
  const location = useLocation();
  if (status === "loading") return <Spinner label="Opening your workspace" />;
  if (status === "expired") return <Navigate to="/session-expired" replace />;
  if (status !== "signed_in") return <Navigate to={`/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  return <Outlet />;
}

/** Sign-in screens bounce signed-in users into the app. */
function GuestOnly({ children }: { children: ReactNode }) {
  const { status } = useSession();
  if (status === "loading") return <Spinner label="Checking your session" />;
  if (status === "signed_in") return <Navigate to="/" replace />;
  return <>{children}</>;
}

const page = (el: ReactNode) => <Suspense fallback={<Spinner />}>{el}</Suspense>;

function NotFound() {
  return (
    <div className="py-24 text-center">
      <p className="font-mono text-[12px] text-muted">404</p>
      <h1 className="mt-2 font-display text-2xl font-semibold">This page doesn’t exist</h1>
    </div>
  );
}

export const router = createBrowserRouter([
  { path: "/sign-in", element: <GuestOnly><SignInPage /></GuestOnly> },
  { path: "/forgot-password", element: <ForgotPasswordPage /> },
  { path: "/reset-password", element: <ResetPasswordPage /> },
  { path: "/verify-email", element: <VerifyEmailPage /> },
  { path: "/session-expired", element: <GuestOnly><SessionExpiredPage /></GuestOnly> },
  { path: "/no-access", element: <NoAccessPage /> },
  {
    element: <RequireSession />,
    children: [
      {
        element: <AppShell />,
        children: [
          { index: true, element: page(<Overview />) },
          { path: "articles", element: page(<ArticlesList preset="all" />) },
          { path: "articles/review", element: page(<ArticlesList preset="review" />) },
          { path: "articles/scheduled", element: page(<ArticlesList preset="scheduled" />) },
          { path: "articles/published", element: page(<ArticlesList preset="published" />) },
          { path: "articles/new", element: page(<ArticleEditor />) },
          { path: "articles/:id", element: page(<ArticleEditor />) },
          { path: "pages", element: page(<PagesList />) },
          { path: "pages/:id", element: page(<PageEditor />) },
          { path: "categories", element: page(<Categories />) },
          { path: "tags", element: page(<Tags />) },
          { path: "media", element: page(<Media />) },
          { path: "analytics", element: page(<Analytics />) },
          { path: "activity", element: page(<ActivityPage />) },
          { path: "team", element: page(<Team />) },
          { path: "roles", element: page(<Roles />) },
          { path: "settings", element: page(<Settings />) },
          { path: "*", element: <NotFound /> },
        ],
      },
    ],
  },
]);
