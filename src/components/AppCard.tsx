import { ArrowUpRight, Download, Smartphone } from 'lucide-react';
import { AppItem, formatBytes } from '../types/models';
import { StudioMedia } from './StudioMedia';

interface AppCardProps {
  app: AppItem;
  verifiedDownloads?: number;
  onSelect: (slug: string) => void;
}

export function AppCard({ app, verifiedDownloads = 0, onSelect }: AppCardProps) {
  const description =
    app.shortDescription || app.summary || 'Official Android release by LT APPS.';

  return (
    <article
      onClick={() => onSelect(app.slug)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(app.slug);
        }
      }}
      tabIndex={0}
      role="button"
      className="group glass-panel rounded-2xl overflow-hidden flex flex-col text-left transition-transform duration-200 hover:-translate-y-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
    >
      <div className="aspect-[16/10] bg-slate-900/70 overflow-hidden border-b border-white/[0.07] relative">
        <StudioMedia
          src={app.coverUrl}
          imageKey={app.imageKey || 'preview_one'}
          alt={`${app.title} preview`}
          title={app.title}
          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#06080D]/80 via-transparent to-transparent pointer-events-none" />
      </div>

      <div className="p-5 sm:p-6 flex-1 flex flex-col justify-between gap-4">
        <div>
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-slate-900/90 border border-white/10 overflow-hidden shrink-0 flex items-center justify-center">
              {app.iconUrl ? (
                <StudioMedia
                  src={app.iconUrl}
                  alt={`${app.title} icon`}
                  className="w-full h-full object-contain p-1"
                />
              ) : (
                <Smartphone className="w-5 h-5 text-blue-400" aria-hidden="true" />
              )}
            </div>

            <div className="min-w-0 flex-1">
              {/* Unboxed metadata line with typographic separators (zero pills) */}
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                <span>{app.category}</span>
                {app.currentVersionName && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      v{app.currentVersionName}
                    </span>
                  </>
                )}
                {app.featured && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-blue-400 font-medium">Featured</span>
                  </>
                )}
              </div>

              <h3 className="mt-1 font-display text-lg font-semibold text-white truncate">
                {app.title}
              </h3>
            </div>
          </div>

          <p className="mt-3.5 text-sm text-slate-300 leading-relaxed line-clamp-2">
            {description}
          </p>
        </div>

        <div className="pt-3.5 border-t border-white/[0.07] flex items-center justify-between gap-3 text-xs text-slate-400">
          <div className="flex items-center gap-2 font-mono tabular-nums truncate">
            {app.apkSizeBytes ? (
              <span>{formatBytes(app.apkSizeBytes)}</span>
            ) : (
              <span>Android APK</span>
            )}
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-slate-300">
              <Download className="w-3 h-3 text-blue-400" aria-hidden="true" />
              {verifiedDownloads}
            </span>
          </div>

          <span className="inline-flex items-center gap-1 font-medium text-blue-400 group-hover:text-blue-300 whitespace-nowrap shrink-0">
            View App
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
        </div>
      </div>
    </article>
  );
}
