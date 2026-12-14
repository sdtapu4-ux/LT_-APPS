import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Download,
  History,
  Info,
  Lock,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import {
  collection,
  getDocs,
  limit,
  query,
  Timestamp,
  where,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { apiUrl } from '../lib/api';
import { useSeoMetadata } from '../lib/seo';
import { AppCard } from '../components/AppCard';
import { StudioMedia } from '../components/StudioMedia';
import { AppItem, AppVersion, formatBytes } from '../types/models';

interface AppDetailsPageProps {
  slug: string;
  apps: AppItem[];
  loadingCatalog: boolean;
  downloadCounts: Record<string, number>;
  onNavigate: (path: string) => void;
  onRefreshCounts: () => Promise<void>;
}

function toDate(val: unknown): Date | null {
  if (val instanceof Timestamp) return val.toDate();
  if (val instanceof Date) return val;
  return null;
}

export function AppDetailsPage({
  slug,
  apps,
  loadingCatalog,
  downloadCounts,
  onNavigate,
  onRefreshCounts,
}: AppDetailsPageProps) {
  const app = useMemo(
    () => apps.find((item) => item.slug === slug || item.id === slug),
    [apps, slug]
  );

  const [versions, setVersions] = useState<AppVersion[]>([]);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [downloadStatus, setDownloadStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const jsonLd = useMemo(() => {
    if (!app) return null;
    return {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: app.title,
      operatingSystem: 'Android',
      applicationCategory: app.category,
      softwareVersion: app.currentVersionName || undefined,
      description: app.shortDescription || app.summary || '',
      author: {
        '@type': 'Organization',
        name: 'LT APPS',
      },
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
      },
    };
  }, [app]);

  useSeoMetadata({
    title: app ? `${app.title} — LT APPS` : 'Application Details — LT APPS',
    description:
      app?.shortDescription ||
      app?.summary ||
      'Official Android application published by LT APPS.',
    canonicalPath: `/apps/${slug}`,
    jsonLd,
  });

  useEffect(() => {
    if (!app?.id) {
      setVersions([]);
      return;
    }
    let active = true;
    async function loadVersions() {
      try {
        const snap = await getDocs(
          query(
            collection(db, 'app_versions'),
            where('appId', '==', app!.id),
            where('status', 'in', ['active', 'archived']),
            limit(20)
          )
        );
        if (!active) return;
        const list: AppVersion[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            appId: String(data.appId || ''),
            versionName: String(data.versionName || ''),
            versionCode: Number(data.versionCode) || 0,
            minAndroidVersion:
              typeof data.minAndroidVersion === 'string'
                ? data.minAndroidVersion
                : '',
            targetAndroidVersion:
              typeof data.targetAndroidVersion === 'string'
                ? data.targetAndroidVersion
                : '',
            releaseNotes:
              typeof data.releaseNotes === 'string' ? data.releaseNotes : '',
            whatsNew: typeof data.whatsNew === 'string' ? data.whatsNew : '',
            apkStorageId: String(data.apkStorageId || ''),
            apkFileName: String(data.apkFileName || ''),
            apkSizeBytes: Number(data.apkSizeBytes) || 0,
            apkSha256: String(data.apkSha256 || ''),
            apkVerifiedZip: Boolean(data.apkVerifiedZip),
            status: data.status as AppVersion['status'],
            ownerId: String(data.ownerId || ''),
            publishedAt: toDate(data.publishedAt),
            createdAt: toDate(data.createdAt),
            updatedAt: toDate(data.updatedAt),
          };
        });
        list.sort((a, b) => b.versionCode - a.versionCode);
        setVersions(list);
      } catch {
        if (active) setVersions([]);
      }
    }
    loadVersions();
    return () => {
      active = false;
    };
  }, [app]);

  const relatedApps = useMemo(() => {
    if (!app) return [];
    return apps
      .filter((item) => item.id !== app.id)
      .sort((a, b) => {
        const aSame = a.category === app.category ? 1 : 0;
        const bSame = b.category === app.category ? 1 : 0;
        return bSame - aSame;
      })
      .slice(0, 3);
  }, [apps, app]);

  const triggerDownload = async (versionId?: string) => {
    if (!app) return;
    setDownloadBusy(true);
    setDownloadStatus(null);
    try {
      const qs = versionId
        ? `?versionId=${encodeURIComponent(versionId)}`
        : '';
      const endpoint = apiUrl(
        `/api/apps/${encodeURIComponent(app.id)}/download${qs}`
      );
      const resp = await fetch(endpoint);

      if (!resp.ok) {
        const body = await resp.json().catch(() => null);
        throw new Error(
          body?.error || 'Unable to download APK package at this time.'
        );
      }

      const blob = await resp.blob();
      const disposition = resp.headers.get('Content-Disposition') || '';
      const match = disposition.match(/filename="([^"]+)"/);
      const fileName = match
        ? match[1]
        : `${app.slug}-v${app.currentVersionName || '1.0'}.apk`;

      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);

      setDownloadStatus({
        type: 'success',
        text: `Download started (${fileName}). Verify SHA-256 before installing.`,
      });
      setTimeout(() => {
        onRefreshCounts().catch(() => {});
      }, 600);
    } catch (err) {
      setDownloadStatus({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'APK download failed. Please retry.',
      });
    } finally {
      setDownloadBusy(false);
    }
  };

  if (loadingCatalog) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-6 animate-pulse">
        <div className="h-5 w-32 bg-white/10 rounded" />
        <div className="glass-panel rounded-2xl p-8 h-64" />
      </div>
    );
  }

  if (!app) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-20 text-center">
        <div className="glass-panel rounded-2xl p-10">
          <AlertCircle className="w-8 h-8 text-amber-400 mx-auto mb-3" />
          <h1 className="font-display text-2xl font-bold text-white">
            Application Not Found
          </h1>
          <p className="mt-2 text-sm text-slate-300">
            This application is not currently published or its URL has changed.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/apps')}
            className="mt-6 px-5 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-500 cursor-pointer"
          >
            Return to Apps Directory
          </button>
        </div>
      </div>
    );
  }

  const screenshots = app.screenshots || [];
  const screenshotAlts = app.screenshotAlts || [];
  const hasRealApk = Boolean(app.apkStorageId && app.apkSizeBytes);
  const previousVersions = versions.filter(
    (v) => v.status === 'archived' && v.id !== app.activeVersionId
  );

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 space-y-10">
      <button
        type="button"
        onClick={() => onNavigate('/apps')}
        className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-slate-300 hover:text-white cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to Apps Directory
      </button>

      {/* Main Header Glass Card */}
      <div className="glass-panel rounded-2xl overflow-hidden">
        {(app.coverUrl || app.imageKey) && (
          <div className="aspect-[21/7] min-h-[180px] bg-slate-950 border-b border-white/[0.08] relative overflow-hidden">
            <StudioMedia
              src={app.coverUrl}
              imageKey={app.imageKey || 'obsidian'}
              alt={`${app.title} banner`}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#06080D] via-[#06080D]/40 to-transparent" />
          </div>
        )}

        <div className="p-6 sm:p-8 lg:p-10 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
          <div className="flex items-start gap-5">
            <div className="w-20 h-20 rounded-2xl bg-slate-900 border border-white/15 overflow-hidden shrink-0 flex items-center justify-center">
              {app.iconUrl ? (
                <StudioMedia
                  src={app.iconUrl}
                  alt={`${app.title} app icon`}
                  className="w-full h-full object-contain p-1.5"
                />
              ) : (
                <Smartphone className="w-8 h-8 text-blue-400" />
              )}
            </div>

            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                <span>{app.category}</span>
                <span aria-hidden="true">·</span>
                <span>Developer: LT APPS</span>
                {app.packageName && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{app.packageName}</span>
                  </>
                )}
              </div>

              <h1 className="mt-1.5 font-display text-2xl sm:text-4xl font-bold text-white">
                {app.title}
              </h1>

              <p className="mt-2.5 text-sm sm:text-base text-slate-300 max-w-2xl leading-relaxed">
                {app.shortDescription || app.summary}
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-3 shrink-0">
            <button
              type="button"
              disabled={!hasRealApk || downloadBusy}
              onClick={() => triggerDownload()}
              className="inline-flex items-center justify-center gap-2 px-6 py-3.5 text-sm font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4" />
              {downloadBusy
                ? 'Preparing APK...'
                : hasRealApk
                ? `Download APK${
                    app.currentVersionName ? ` (v${app.currentVersionName})` : ''
                  }`
                : 'APK Unavailable'}
            </button>

            <div className="font-mono text-xs text-slate-400 tabular-nums text-left lg:text-right">
              {app.apkSizeBytes ? formatBytes(app.apkSizeBytes) : 'Size unavailable'} ·{' '}
              {downloadCounts[app.id] || 0} verified downloads
            </div>
          </div>
        </div>

        {downloadStatus && (
          <div
            role="status"
            className={`mx-6 sm:mx-8 lg:mx-10 mb-6 px-4 py-3 rounded-xl border text-xs sm:text-sm flex items-center gap-2.5 ${
              downloadStatus.type === 'success'
                ? 'bg-emerald-950/50 border-emerald-500/30 text-emerald-200'
                : 'bg-red-950/50 border-red-500/30 text-red-200'
            }`}
          >
            {downloadStatus.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            )}
            <span>{downloadStatus.text}</span>
          </div>
        )}

        {/* Technical Metadata Strip */}
        <div className="border-t border-white/[0.08] grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.08] bg-white/[0.02]">
          <div className="p-4 sm:p-5">
            <div className="text-xs text-slate-400">Current Version</div>
            <div className="mt-1 font-mono text-sm font-medium text-white tabular-nums">
              {app.currentVersionName || '—'}
              {app.currentVersionCode ? ` (${app.currentVersionCode})` : ''}
            </div>
          </div>
          <div className="p-4 sm:p-5">
            <div className="text-xs text-slate-400">Latest Update</div>
            <div className="mt-1 font-mono text-sm font-medium text-white tabular-nums">
              {app.updatedAt
                ? app.updatedAt.toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })
                : '—'}
            </div>
          </div>
          <div className="p-4 sm:p-5">
            <div className="text-xs text-slate-400">Android Compatibility</div>
            <div className="mt-1 text-sm font-medium text-white">
              {app.minAndroidVersion || 'Android 8.0+'}
              {app.targetAndroidVersion
                ? ` · Target ${app.targetAndroidVersion}`
                : ''}
            </div>
          </div>
          <div className="p-4 sm:p-5">
            <div className="text-xs text-slate-400">Package Verification</div>
            <div className="mt-1 text-sm font-medium text-emerald-300 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                {app.apkVerifiedZip
                  ? 'APK ZIP & SHA-256 Verified'
                  : 'Metadata Owner-Entered'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Screenshots Gallery */}
      {screenshots.length > 0 && (
        <section className="space-y-4">
          <h2 className="font-display text-xl font-semibold text-white">
            Screenshots
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {screenshots.map((url, idx) => (
              <button
                key={`${url}-${idx}`}
                type="button"
                onClick={() => setLightboxIdx(idx)}
                className="glass-panel rounded-xl overflow-hidden aspect-[9/16] bg-slate-900 hover:scale-[1.01] transition-transform cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <StudioMedia
                  src={url}
                  alt={
                    screenshotAlts[idx] ||
                    `${app.title} screenshot ${idx + 1}`
                  }
                  className="w-full h-full object-cover"
                />
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Main Content Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-8 space-y-8">
          <section className="glass-panel rounded-2xl p-6 sm:p-8 space-y-4">
            <h2 className="font-display text-xl font-semibold text-white">
              About This Application
            </h2>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed whitespace-pre-wrap">
              {app.fullDescription || app.summary || app.shortDescription}
            </p>
          </section>

          {app.whatsNew && (
            <section className="glass-panel rounded-2xl p-6 sm:p-8 space-y-3">
              <h2 className="font-display text-xl font-semibold text-white">
                What&apos;s New
              </h2>
              <p className="text-sm sm:text-base text-slate-300 leading-relaxed whitespace-pre-wrap">
                {app.whatsNew}
              </p>
            </section>
          )}

          {app.keyFeatures && app.keyFeatures.length > 0 && (
            <section className="glass-panel rounded-2xl p-6 sm:p-8 space-y-4">
              <h2 className="font-display text-xl font-semibold text-white">
                Main Features
              </h2>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {app.keyFeatures.map((feat, i) => (
                  <li
                    key={i}
                    className="flex items-start gap-2.5 text-sm text-slate-300"
                  >
                    <CheckCircle2 className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Previous Versions (only if enabled by owner) */}
          {app.showPreviousVersions && previousVersions.length > 0 && (
            <section className="glass-panel rounded-2xl p-6 sm:p-8 space-y-4">
              <div className="flex items-center gap-2">
                <History className="w-5 h-5 text-blue-400" />
                <h2 className="font-display text-xl font-semibold text-white">
                  Previous Versions
                </h2>
              </div>
              <div className="divide-y divide-white/[0.07]">
                {previousVersions.map((ver) => (
                  <div
                    key={ver.id}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="font-mono text-sm font-medium text-white tabular-nums">
                        v{ver.versionName} (Code {ver.versionCode})
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        {formatBytes(ver.apkSizeBytes)} ·{' '}
                        {ver.releaseNotes || 'Archived release'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => triggerDownload(ver.id)}
                      className="px-3.5 py-2 text-xs font-medium text-blue-300 bg-white/[0.05] border border-white/10 rounded-lg hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Download v{ver.versionName}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Right Sidebar: Checksum, Permissions, Installation Guidance */}
        <aside className="lg:col-span-4 space-y-6">
          {app.apkSha256 && (
            <div className="glass-panel rounded-2xl p-6 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <Lock className="w-4 h-4 text-emerald-400" />
                <span>SHA-256 Package Checksum</span>
              </div>
              <p className="font-mono text-xs text-slate-300 break-all bg-black/40 p-3 rounded-lg border border-white/[0.06]">
                {app.apkSha256}
              </p>
              <p className="text-xs text-slate-400">
                Computed server-side on upload. Manifest fields are owner-entered unless noted otherwise.
              </p>
            </div>
          )}

          {app.permissionsInfo && app.permissionsInfo.length > 0 && (
            <div className="glass-panel rounded-2xl p-6 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Info className="w-4 h-4 text-blue-400" />
                <span>Permissions Information</span>
              </div>
              <ul className="space-y-2 text-xs text-slate-300">
                {app.permissionsInfo.map((perm, idx) => (
                  <li key={idx} className="pb-2 border-b border-white/[0.06] last:border-0 last:pb-0">
                    {perm}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="glass-panel rounded-2xl p-6 space-y-3">
            <h3 className="font-display text-sm font-semibold text-white">
              Android Installation Guide
            </h3>
            <ol className="space-y-2 text-xs text-slate-300 list-decimal list-inside leading-relaxed">
              <li>Download the official APK package above.</li>
              <li>Open the downloaded .apk file from your browser or Files app.</li>
              <li>If prompted, allow installation from this source in Android settings.</li>
              <li>Confirm installation and optionally verify the SHA-256 digest.</li>
            </ol>
          </div>
        </aside>
      </div>

      {/* Related Applications */}
      {relatedApps.length > 0 && (
        <section className="pt-6 border-t border-white/[0.08] space-y-6">
          <h2 className="font-display text-xl font-semibold text-white">
            More from LT APPS
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {relatedApps.map((item) => (
              <AppCard
                key={item.id}
                app={item}
                verifiedDownloads={downloadCounts[item.id] || 0}
                onSelect={(s) => onNavigate(`/apps/${s}`)}
              />
            ))}
          </div>
        </section>
      )}

      {/* Screenshot Lightbox */}
      {lightboxIdx !== null && screenshots[lightboxIdx] && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxIdx(null)}
        >
          <button
            type="button"
            aria-label="Close screenshot preview"
            onClick={() => setLightboxIdx(null)}
            className="absolute top-4 right-4 p-2.5 rounded-xl bg-white/10 text-white hover:bg-white/20 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={
              screenshots[lightboxIdx].trim().startsWith('/api/media/')
                ? apiUrl(screenshots[lightboxIdx].trim())
                : screenshots[lightboxIdx]
            }
            alt={
              screenshotAlts[lightboxIdx] ||
              `${app.title} screenshot ${lightboxIdx + 1}`
            }
            referrerPolicy="no-referrer"
            className="max-h-[88vh] max-w-[92vw] rounded-2xl object-contain border border-white/15"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
