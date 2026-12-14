import { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Layers,
  Megaphone,
  Shield,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { motion } from 'motion/react';
import { AppCard } from '../components/AppCard';
import { StudioMedia } from '../components/StudioMedia';
import { useAuth } from '../context/AuthContext';
import { useSeoMetadata } from '../lib/seo';
import {
  Announcement,
  AppItem,
  Category,
  SiteConfig,
} from '../types/models';

interface HomePageProps {
  loading: boolean;
  apps: AppItem[];
  categories: Category[];
  announcements: Announcement[];
  siteConfig: SiteConfig;
  downloadCounts: Record<string, number>;
  onNavigate: (path: string) => void;
}

export function HomePage({
  loading,
  apps,
  categories,
  announcements,
  siteConfig,
  downloadCounts,
  onNavigate,
}: HomePageProps) {
  const { isAdmin } = useAuth();

  useSeoMetadata({
    title: siteConfig.seoTitle || 'LT APPS — Your Apps. Your Ecosystem.',
    description:
      siteConfig.seoDescription ||
      'Discover and download official Android applications published directly by LT APPS.',
    canonicalPath: '/',
  });

  const featuredApps = useMemo(
    () => apps.filter((a) => a.featured).slice(0, 3),
    [apps]
  );

  const latestReleases = useMemo(() => {
    return [...apps]
      .sort((a, b) => {
        const ta = a.publishedAt?.getTime() || a.createdAt?.getTime() || 0;
        const tb = b.publishedAt?.getTime() || b.createdAt?.getTime() || 0;
        return tb - ta;
      })
      .slice(0, 3);
  }, [apps]);

  const popularApps = useMemo(() => {
    return [...apps]
      .sort(
        (a, b) => (downloadCounts[b.id] || 0) - (downloadCounts[a.id] || 0)
      )
      .filter((a) => (downloadCounts[a.id] || 0) > 0)
      .slice(0, 3);
  }, [apps, downloadCounts]);

  const recentlyUpdatedApps = useMemo(() => {
    return [...apps]
      .sort((a, b) => {
        const ta = a.updatedAt?.getTime() || 0;
        const tb = b.updatedAt?.getTime() || 0;
        return tb - ta;
      })
      .slice(0, 3);
  }, [apps]);

  const activeCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const app of apps) {
      counts.set(app.category, (counts.get(app.category) || 0) + 1);
    }
    if (categories.length > 0) {
      return categories
        .filter((c) => c.enabled && (counts.get(c.name) || 0) > 0)
        .map((c) => ({ name: c.name, count: counts.get(c.name) || 0 }));
    }
    return Array.from(counts.entries()).map(([name, count]) => ({
      name,
      count,
    }));
  }, [apps, categories]);

  return (
    <div className="relative overflow-hidden">
      {/* Controlled Soft Ambient Lighting */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 left-1/2 -translate-x-1/2 w-[900px] h-[520px] rounded-full opacity-25 blur-[130px]"
        style={{
          background:
            'radial-gradient(circle, rgba(59,130,246,0.45) 0%, rgba(15,23,42,0) 70%)',
        }}
      />

      {/* Maintenance Notice or Published Announcements */}
      {(siteConfig.maintenanceNotice || announcements.length > 0) && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-3">
          {siteConfig.maintenanceNotice && (
            <div className="glass-surface rounded-xl px-4 py-3 border-amber-500/30 flex items-center gap-3 text-xs sm:text-sm text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{siteConfig.maintenanceNotice}</span>
            </div>
          )}
          {announcements.map((ann) => (
            <div
              key={ann.id}
              className={`glass-surface rounded-xl px-4 py-3 flex items-start sm:items-center justify-between gap-4 text-xs sm:text-sm ${
                ann.priority === 'high'
                  ? 'border-blue-500/40 text-blue-100'
                  : 'text-slate-200'
              }`}
            >
              <div className="flex items-start sm:items-center gap-3">
                <Megaphone
                  className={`w-4 h-4 shrink-0 mt-0.5 sm:mt-0 ${
                    ann.priority === 'high' ? 'text-blue-400' : 'text-slate-400'
                  }`}
                />
                <div>
                  <span className="font-semibold text-white mr-2">
                    {ann.title}
                  </span>
                  <span className="text-slate-300">{ann.message}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Hero Section */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-16 lg:pt-16 lg:pb-20 relative">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-6 flex flex-col justify-center py-2"
          >
            <p className="text-sm font-medium text-blue-400 tracking-wide mb-3">
              LT APPS · Your Apps. Your Ecosystem.
            </p>
            <h1
              className="font-display font-bold tracking-tight text-white leading-[1.08] [text-wrap:balance] max-w-2xl"
              style={{ fontSize: 'clamp(2.25rem, 4.2vw, 3.75rem)' }}
            >
              {siteConfig.heroHeadline}
            </h1>
            <p className="mt-5 text-base sm:text-lg text-slate-300 leading-relaxed max-w-xl">
              {siteConfig.heroSubheadline}
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => onNavigate('/apps')}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
              >
                {siteConfig.primaryCtaLabel || 'Explore Apps'}
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('/about')}
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-medium text-slate-200 glass-panel rounded-xl hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                About LT APPS
              </button>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, scale: 0.985 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-6"
          >
            <div className="h-full glass-panel rounded-2xl overflow-hidden p-2">
              <div className="h-full rounded-xl overflow-hidden bg-slate-950 relative">
                <StudioMedia
                  imageKey="obsidian"
                  lazy={false}
                  alt="LT APPS flagship Android hardware ecosystem"
                  title="LT APPS Ecosystem"
                  className="w-full h-full min-h-[260px] lg:min-h-[420px] object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#06080D]/70 via-transparent to-transparent pointer-events-none" />
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Catalog Sections driven strictly by real Firestore data */}
      {loading ? (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[0, 1, 2].map((slot) => (
              <div
                key={slot}
                className="glass-panel rounded-2xl overflow-hidden animate-pulse"
              >
                <div className="aspect-[16/10] bg-white/5" />
                <div className="p-6 space-y-3">
                  <div className="h-4 w-28 bg-white/10 rounded" />
                  <div className="h-6 w-48 bg-white/10 rounded" />
                  <div className="h-4 w-full bg-white/5 rounded" />
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : apps.length === 0 ? (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
          <div className="glass-panel rounded-2xl p-10 text-center">
            <Smartphone className="w-9 h-9 text-blue-400 mx-auto mb-3" />
            <h2 className="font-display text-xl font-semibold text-white">
              Official Catalog Preparing for Release
            </h2>
            <p className="mt-2 text-sm text-slate-300 max-w-lg mx-auto leading-relaxed">
              No public Android releases have been published yet. All applications shown here are uploaded, verified, and published directly by the LT APPS studio owner.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('/contact')}
                className="px-5 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-500 transition-colors cursor-pointer"
              >
                Contact LT APPS
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => onNavigate('/admin')}
                  className="px-5 py-2.5 text-sm font-medium text-slate-200 glass-panel rounded-xl hover:bg-white/[0.08] transition-colors cursor-pointer"
                >
                  Open Owner Console to Publish
                </button>
              )}
            </div>
          </div>
        </section>
      ) : (
        <div className="space-y-16 py-8">
          {/* 1. Featured Applications */}
          {featuredApps.length > 0 && (
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="flex items-end justify-between gap-4 mb-7">
                <div>
                  <p className="text-xs font-medium text-blue-400 mb-1">
                    Highlighted Releases
                  </p>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
                    Featured Applications
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/apps')}
                  className="text-sm font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap cursor-pointer"
                >
                  Browse all →
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {featuredApps.map((app) => (
                  <AppCard
                    key={app.id}
                    app={app}
                    verifiedDownloads={downloadCounts[app.id] || 0}
                    onSelect={(slug) => onNavigate(`/apps/${slug}`)}
                  />
                ))}
              </div>
            </section>
          )}

          {/* 2. Latest Releases */}
          <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex items-end justify-between gap-4 mb-7">
              <div>
                <p className="text-xs font-medium text-blue-400 mb-1">
                  Fresh from the Studio
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
                  Latest Releases
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/apps')}
                className="text-sm font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap cursor-pointer"
              >
                View directory →
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {latestReleases.map((app) => (
                <AppCard
                  key={app.id}
                  app={app}
                  verifiedDownloads={downloadCounts[app.id] || 0}
                  onSelect={(slug) => onNavigate(`/apps/${slug}`)}
                />
              ))}
            </div>
          </section>

          {/* 3. Popular Applications (Only shown when verified downloads > 0) */}
          {popularApps.length > 0 && (
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="mb-7">
                <p className="text-xs font-medium text-blue-400 mb-1">
                  Verified Downloads
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
                  Popular Applications
                </h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {popularApps.map((app) => (
                  <AppCard
                    key={app.id}
                    app={app}
                    verifiedDownloads={downloadCounts[app.id] || 0}
                    onSelect={(slug) => onNavigate(`/apps/${slug}`)}
                  />
                ))}
              </div>
            </section>
          )}

          {/* 4. Recently Updated Apps */}
          {recentlyUpdatedApps.length > 0 && (
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="mb-7">
                <p className="text-xs font-medium text-blue-400 mb-1">
                  Active Maintenance
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
                  Recently Updated Apps
                </h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {recentlyUpdatedApps.map((app) => (
                  <AppCard
                    key={app.id}
                    app={app}
                    verifiedDownloads={downloadCounts[app.id] || 0}
                    onSelect={(slug) => onNavigate(`/apps/${slug}`)}
                  />
                ))}
              </div>
            </section>
          )}

          {/* 5. Active Categories */}
          {activeCategories.length > 0 && (
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="mb-7">
                <p className="text-xs font-medium text-blue-400 mb-1">
                  Explore by Domain
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
                  Categories
                </h2>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                {activeCategories.map((cat) => (
                  <button
                    key={cat.name}
                    type="button"
                    onClick={() =>
                      onNavigate(`/apps?category=${encodeURIComponent(cat.name)}`)
                    }
                    className="glass-panel rounded-xl p-4 text-left hover:bg-white/[0.08] transition-colors cursor-pointer"
                  >
                    <div className="text-sm font-semibold text-white truncate">
                      {cat.name}
                    </div>
                    <div className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
                      {cat.count} {cat.count === 1 ? 'app' : 'apps'}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* 6. Why LT APPS */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 border-t border-white/[0.07]">
        <div className="max-w-2xl mb-10">
          <p className="text-xs font-medium text-blue-400 mb-2">
            Platform Standards
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white [text-wrap:balance]">
            Why LT APPS
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            {
              icon: <Shield className="w-5 h-5 text-blue-400" />,
              title: 'Direct Studio Distribution',
              body: 'Every APK is published exclusively by the LT APPS studio owner with zero third-party repackaging.',
            },
            {
              icon: <CheckCircle2 className="w-5 h-5 text-emerald-400" />,
              title: 'SHA-256 Checksum Integrity',
              body: 'Each uploaded APK undergoes archive validation and exposes its server-computed SHA-256 digest.',
            },
            {
              icon: <Cpu className="w-5 h-5 text-blue-400" />,
              title: 'Built for Real Hardware',
              body: 'Tuned for responsive performance and clean dark surfaces across flagship and budget Android phones.',
            },
            {
              icon: <Layers className="w-5 h-5 text-blue-400" />,
              title: 'Transparent Versioning',
              body: 'Clear release notes, explicit Android compatibility notes, and accessible version archives.',
            },
          ].map((pillar) => (
            <div key={pillar.title} className="glass-panel rounded-2xl p-6">
              <div className="mb-4">{pillar.icon}</div>
              <h3 className="font-display text-base font-semibold text-white">
                {pillar.title}
              </h3>
              <p className="mt-2 text-sm text-slate-300 leading-relaxed">
                {pillar.body}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* 7. Studio Introduction */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="glass-panel rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-6 min-h-[240px] bg-slate-950">
            <StudioMedia
              imageKey="studio"
              alt="LT APPS independent software engineering studio"
              title="LT APPS Studio"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="lg:col-span-6 p-7 sm:p-10 flex flex-col justify-center">
            <p className="text-xs font-medium text-blue-400 mb-2">
              The Studio
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
              Crafted independently by LT APPS
            </h2>
            <p className="mt-4 text-sm sm:text-base text-slate-300 leading-relaxed">
              {siteConfig.aboutVision}
            </p>
            <div className="mt-6">
              <button
                type="button"
                onClick={() => onNavigate('/about')}
                className="inline-flex items-center gap-2 text-sm font-medium text-blue-400 hover:text-blue-300 cursor-pointer"
              >
                Read our studio philosophy
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 8. Call-To-Action Section */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="glass-panel rounded-2xl p-8 sm:p-12 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="max-w-xl">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-blue-400 mb-2">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>LT APPS Ecosystem</span>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
              Ready to explore official releases?
            </h2>
            <p className="mt-2 text-sm sm:text-base text-slate-300">
              Browse the full Android directory or send feedback directly to the studio team.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('/apps')}
              className="px-5 py-3 text-sm font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-500 transition-colors whitespace-nowrap cursor-pointer"
            >
              Browse Apps
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/contact')}
              className="px-5 py-3 text-sm font-medium text-slate-200 border border-white/15 rounded-xl hover:bg-white/[0.06] transition-colors whitespace-nowrap cursor-pointer"
            >
              Contact Us
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
