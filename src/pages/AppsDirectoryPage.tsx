import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Search, Smartphone, X } from 'lucide-react';
import { AppCard } from '../components/AppCard';
import { useSeoMetadata } from '../lib/seo';
import { AppItem, Category } from '../types/models';

interface AppsDirectoryPageProps {
  loading: boolean;
  apps: AppItem[];
  categories: Category[];
  downloadCounts: Record<string, number>;
  initialCategory?: string;
  onNavigate: (path: string) => void;
}

type SortOption = 'latest' | 'name' | 'downloads';
type HighlightFilter = 'all' | 'featured' | 'updated';

const PAGE_SIZE = 12;

export function AppsDirectoryPage({
  loading,
  apps,
  categories,
  downloadCounts,
  initialCategory = 'All',
  onNavigate,
}: AppsDirectoryPageProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategory);
  const [sortBy, setSortBy] = useState<SortOption>('latest');
  const [highlightFilter, setHighlightFilter] = useState<HighlightFilter>('all');
  const [page, setPage] = useState(1);
  const [showSuggestions, setShowSuggestions] = useState(false);

  useSeoMetadata({
    title: 'Apps Directory — LT APPS',
    description:
      'Search, filter, and download official Android applications published by LT APPS.',
    canonicalPath: '/apps',
  });

  useEffect(() => {
    setSelectedCategory(initialCategory || 'All');
    setPage(1);
  }, [initialCategory]);

  // Only show categories that contain published apps
  const availableCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const app of apps) {
      counts.set(app.category, (counts.get(app.category) || 0) + 1);
    }
    if (categories.length > 0) {
      return categories
        .filter((c) => c.enabled && (counts.get(c.name) || 0) > 0)
        .map((c) => c.name);
    }
    return Array.from(counts.keys());
  }, [apps, categories]);

  const suggestions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || q.length < 1) return [];
    return apps
      .filter(
        (a) =>
          a.title.toLowerCase().includes(q) ||
          a.category.toLowerCase().includes(q)
      )
      .slice(0, 5);
  }, [apps, searchQuery]);

  const filteredApps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = apps.filter((app) => {
      if (selectedCategory !== 'All' && app.category !== selectedCategory) {
        return false;
      }
      if (highlightFilter === 'featured' && !app.featured) {
        return false;
      }
      if (q) {
        const hay = [
          app.title,
          app.shortDescription,
          app.fullDescription,
          app.summary,
          app.category,
          app.packageName,
          ...(app.keyFeatures || []),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (highlightFilter === 'updated') {
        const ua = a.updatedAt?.getTime() || 0;
        const ub = b.updatedAt?.getTime() || 0;
        if (ub !== ua) return ub - ua;
      }
      if (sortBy === 'name') {
        return a.title.localeCompare(b.title);
      }
      if (sortBy === 'downloads') {
        return (downloadCounts[b.id] || 0) - (downloadCounts[a.id] || 0);
      }
      const ta =
        a.publishedAt?.getTime() ||
        a.updatedAt?.getTime() ||
        a.createdAt?.getTime() ||
        0;
      const tb =
        b.publishedAt?.getTime() ||
        b.updatedAt?.getTime() ||
        b.createdAt?.getTime() ||
        0;
      return tb - ta;
    });

    return list;
  }, [apps, searchQuery, selectedCategory, highlightFilter, sortBy, downloadCounts]);

  const totalPages = Math.max(1, Math.ceil(filteredApps.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedApps = filteredApps.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-14 space-y-8">
      <div>
        <p className="text-xs font-medium text-blue-400 mb-2">
          Official Android Catalog
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">
          Apps Directory
        </h1>
        <p className="mt-2 text-sm sm:text-base text-slate-300 max-w-2xl">
          Browse published LT APPS releases. Only verified published applications are listed publicly.
        </p>
      </div>

      {/* Search & Controls Bar */}
      <div className="glass-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          {/* Search Input with Suggestions */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="Search applications"
              value={searchQuery}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 160)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
                setShowSuggestions(true);
              }}
              placeholder="Search by app name, category, or feature..."
              className="w-full pl-10 pr-10 py-2.5 text-sm glass-input rounded-xl"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setSearchQuery('');
                  setPage(1);
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}

            {showSuggestions && suggestions.length > 0 && (
              <div className="absolute z-30 left-0 right-0 mt-1.5 glass-surface rounded-xl overflow-hidden shadow-2xl border border-white/15">
                {suggestions.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onMouseDown={() => onNavigate(`/apps/${item.slug}`)}
                    className="w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 text-sm hover:bg-white/[0.08] cursor-pointer"
                  >
                    <span className="font-medium text-white truncate">
                      {item.title}
                    </span>
                    <span className="text-xs text-slate-400 shrink-0">
                      {item.category}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Highlight & Sort Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-white/[0.04] border border-white/[0.08] rounded-xl">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'featured', label: 'Featured' },
                  { id: 'updated', label: 'Recently Updated' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setHighlightFilter(tab.id);
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                    highlightFilter === tab.id
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <select
              aria-label="Sort applications"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="px-3.5 py-2 text-xs sm:text-sm glass-input rounded-xl cursor-pointer"
            >
              <option value="latest">Sort: Latest</option>
              <option value="name">Sort: Name (A–Z)</option>
              <option value="downloads">Sort: Verified Downloads</option>
            </select>
          </div>
        </div>

        {/* Category Filter Buttons */}
        {availableCategories.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/[0.07]">
            {(['All', ...availableCategories] as string[]).map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setSelectedCategory(cat);
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-white text-slate-950'
                      : 'bg-white/[0.04] text-slate-300 hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Results Count */}
      <div className="flex items-center justify-between text-xs text-slate-400">
        <span className="font-mono tabular-nums">
          {filteredApps.length}{' '}
          {filteredApps.length === 1 ? 'application' : 'applications'} found
        </span>
        {(searchQuery || selectedCategory !== 'All' || highlightFilter !== 'all') && (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSelectedCategory('All');
              setHighlightFilter('all');
              setPage(1);
            }}
            className="text-blue-400 hover:underline cursor-pointer"
          >
            Reset filters
          </button>
        )}
      </div>

      {/* Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[0, 1, 2, 3, 4, 5].map((slot) => (
            <div
              key={slot}
              className="glass-panel rounded-2xl overflow-hidden animate-pulse"
            >
              <div className="aspect-[16/10] bg-white/5" />
              <div className="p-6 space-y-3">
                <div className="h-4 w-24 bg-white/10 rounded" />
                <div className="h-5 w-44 bg-white/10 rounded" />
                <div className="h-4 w-full bg-white/5 rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : pagedApps.length === 0 ? (
        <div className="glass-panel rounded-2xl p-12 text-center">
          <Smartphone className="w-8 h-8 text-slate-400 mx-auto mb-3" />
          <h2 className="font-display text-lg font-semibold text-white">
            No matching applications
          </h2>
          <p className="mt-1.5 text-sm text-slate-400 max-w-md mx-auto">
            {apps.length === 0
              ? 'No applications have been published yet.'
              : 'Try clearing your search query or switching categories.'}
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {pagedApps.map((app) => (
              <AppCard
                key={app.id}
                app={app}
                verifiedDownloads={downloadCounts[app.id] || 0}
                onSelect={(slug) => onNavigate(`/apps/${slug}`)}
              />
            ))}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 pt-4">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-medium glass-panel rounded-xl disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                Previous
              </button>
              <span className="font-mono text-xs text-slate-300 tabular-nums">
                Page {currentPage} of {totalPages}
              </span>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-medium glass-panel rounded-xl disabled:opacity-40 cursor-pointer"
              >
                Next
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
