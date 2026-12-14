import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { AuthProvider } from './context/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Footer } from './components/Footer';
import { Navbar, PublicRoute } from './components/Navbar';
import { usePublicCatalog } from './hooks/usePublicCatalog';
import { AboutPage } from './pages/AboutPage';
import { AppDetailsPage } from './pages/AppDetailsPage';
import { AppsDirectoryPage } from './pages/AppsDirectoryPage';
import { ContactPage } from './pages/ContactPage';
import { HomePage } from './pages/HomePage';
import { LegalPage } from './pages/LegalPage';

const AdminConsole = lazy(() => import('./components/admin/AdminConsole'));

interface ParsedLocation {
  route: PublicRoute;
  categoryQuery: string;
}

function parseBrowserLocation(): ParsedLocation {
  if (typeof window === 'undefined') {
    return { route: { page: 'home' }, categoryQuery: 'All' };
  }

  // Support legacy #/admin hash URL cleanly
  if (window.location.hash === '#/admin') {
    window.history.replaceState(null, '', '/admin');
    return { route: { page: 'admin' }, categoryQuery: 'All' };
  }

  const pathname = window.location.pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(window.location.search);
  const categoryQuery = params.get('category') || 'All';

  if (pathname === '/admin') {
    return { route: { page: 'admin' }, categoryQuery: 'All' };
  }
  if (pathname === '/apps') {
    return { route: { page: 'apps' }, categoryQuery };
  }
  if (pathname.startsWith('/apps/')) {
    const slug = decodeURIComponent(pathname.slice('/apps/'.length));
    return slug
      ? { route: { page: 'app-detail', slug }, categoryQuery: 'All' }
      : { route: { page: 'apps' }, categoryQuery: 'All' };
  }
  if (pathname === '/about') {
    return { route: { page: 'about' }, categoryQuery: 'All' };
  }
  if (pathname === '/contact') {
    return { route: { page: 'contact' }, categoryQuery: 'All' };
  }
  if (pathname === '/privacy') {
    return { route: { page: 'privacy' }, categoryQuery: 'All' };
  }
  if (pathname === '/terms') {
    return { route: { page: 'terms' }, categoryQuery: 'All' };
  }

  return { route: { page: 'home' }, categoryQuery: 'All' };
}

function AppRouter() {
  const [loc, setLoc] = useState<ParsedLocation>(parseBrowserLocation);
  const catalog = usePublicCatalog();

  useEffect(() => {
    const sync = () => setLoc(parseBrowserLocation());
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
    };
  }, []);

  const navigate = useCallback((path: string) => {
    if (typeof window === 'undefined') return;
    const normalized = path.startsWith('/') ? path : `/${path}`;
    if (window.location.pathname + window.location.search !== normalized) {
      window.history.pushState(null, '', normalized);
    }
    setLoc(parseBrowserLocation());
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  if (loc.route.page === 'admin') {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-[#06080D] text-slate-300 flex items-center justify-center text-sm">
            Loading Owner Console...
          </div>
        }
      >
        <AdminConsole onBackToSite={() => navigate('/')} />
      </Suspense>
    );
  }

  return (
    <div className="min-h-screen bg-[#06080D] text-slate-100 flex flex-col">
      <Navbar currentRoute={loc.route} onNavigate={navigate} />

      <main className="flex-1">
        {loc.route.page === 'home' && (
          <HomePage
            loading={catalog.loading}
            apps={catalog.apps}
            categories={catalog.categories}
            announcements={catalog.announcements}
            siteConfig={catalog.siteConfig}
            downloadCounts={catalog.downloadCounts}
            onNavigate={navigate}
          />
        )}

        {loc.route.page === 'apps' && (
          <AppsDirectoryPage
            loading={catalog.loading}
            apps={catalog.apps}
            categories={catalog.categories}
            downloadCounts={catalog.downloadCounts}
            initialCategory={loc.categoryQuery}
            onNavigate={navigate}
          />
        )}

        {loc.route.page === 'app-detail' && (
          <AppDetailsPage
            slug={loc.route.slug}
            apps={catalog.apps}
            loadingCatalog={catalog.loading}
            downloadCounts={catalog.downloadCounts}
            onNavigate={navigate}
            onRefreshCounts={catalog.refresh}
          />
        )}

        {loc.route.page === 'about' && (
          <AboutPage siteConfig={catalog.siteConfig} onNavigate={navigate} />
        )}

        {loc.route.page === 'contact' && (
          <ContactPage siteConfig={catalog.siteConfig} />
        )}

        {(loc.route.page === 'privacy' || loc.route.page === 'terms') && (
          <LegalPage mode={loc.route.page} siteConfig={catalog.siteConfig} />
        )}
      </main>

      <Footer siteConfig={catalog.siteConfig} onNavigate={navigate} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <AuthProvider>
          <AppRouter />
        </AuthProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
