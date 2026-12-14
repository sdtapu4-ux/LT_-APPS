import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Eye,
  FileArchive,
  ImagePlus,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { logAdminActivity } from '../../lib/activityLog';
import { useAuth } from '../../context/AuthContext';
import {
  APP_IMAGE_KEYS,
  AppImageKey,
  AppItem,
  AppStatus,
  Category,
  createDocId,
  DEFAULT_CATEGORY_SUGGESTIONS,
  formatBytes,
  PACKAGE_REGEX,
  SLUG_REGEX,
  slugify,
  VALIDATION_LIMITS,
} from '../../types/models';
import { StudioMedia } from '../StudioMedia';
import { UploadHandle, uploadFileWithProgress } from './AdminHelpers';

interface AppEditorModalProps {
  editingApp: AppItem | null;
  existingApps?: AppItem[];
  categories: Category[];
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}

function sdkToAndroidLabel(sdk?: number): string | null {
  if (!sdk || sdk < 1) return null;
  const map: Record<number, string> = {
    21: 'Android 5.0',
    22: 'Android 5.1',
    23: 'Android 6.0',
    24: 'Android 7.0',
    25: 'Android 7.1',
    26: 'Android 8.0',
    27: 'Android 8.1',
    28: 'Android 9',
    29: 'Android 10',
    30: 'Android 11',
    31: 'Android 12',
    32: 'Android 12L',
    33: 'Android 13',
    34: 'Android 14',
    35: 'Android 15',
    36: 'Android 16',
  };
  return map[sdk] ? `${map[sdk]} (API ${sdk})` : `Android API ${sdk}`;
}

export function AppEditorModal({
  editingApp,
  existingApps = [],
  categories,
  onClose,
  onSaved,
}: AppEditorModalProps) {
  const { user, getIdToken } = useAuth();

  const categoryChoices =
    categories.filter((c) => c.enabled).length > 0
      ? categories.filter((c) => c.enabled).map((c) => c.name)
      : DEFAULT_CATEGORY_SUGGESTIONS.map((c) => c.name);

  // Core metadata
  const [title, setTitle] = useState(editingApp?.title || '');
  const [slug, setSlug] = useState(editingApp?.slug || '');
  const [packageName, setPackageName] = useState(editingApp?.packageName || '');
  const [category, setCategory] = useState(
    editingApp?.category || categoryChoices[0] || 'Utilities'
  );
  const [shortDesc, setShortDesc] = useState(
    editingApp?.shortDescription || editingApp?.summary || ''
  );
  const [fullDesc, setFullDesc] = useState(
    editingApp?.fullDescription || editingApp?.summary || ''
  );

  // Media
  const [imageKey, setImageKey] = useState<AppImageKey>(
    editingApp?.imageKey || 'obsidian'
  );
  const [iconUrl, setIconUrl] = useState(editingApp?.iconUrl || '');
  const [coverUrl, setCoverUrl] = useState(editingApp?.coverUrl || '');
  const [screenshots, setScreenshots] = useState<string[]>(
    editingApp?.screenshots || []
  );
  const [screenshotAlts, setScreenshotAlts] = useState<string[]>(
    editingApp?.screenshotAlts || []
  );

  // Version & APK
  const [versionName, setVersionName] = useState(
    editingApp?.currentVersionName || '1.0.0'
  );
  const [versionCode, setVersionCode] = useState(
    editingApp?.currentVersionCode || 1
  );
  const [minAndroid, setMinAndroid] = useState(
    editingApp?.minAndroidVersion || 'Android 8.0 (API 26)'
  );
  const [targetAndroid, setTargetAndroid] = useState(
    editingApp?.targetAndroidVersion || 'Android 15 (API 35)'
  );
  const [apkStorageId, setApkStorageId] = useState(
    editingApp?.apkStorageId || ''
  );
  const [apkFileName, setApkFileName] = useState(editingApp?.apkFileName || '');
  const [apkSizeBytes, setApkSizeBytes] = useState(
    editingApp?.apkSizeBytes || 0
  );
  const [apkSha256, setApkSha256] = useState(editingApp?.apkSha256 || '');
  const [apkVerifiedZip, setApkVerifiedZip] = useState(
    editingApp?.apkVerifiedZip || false
  );

  // Release notes, features, permissions
  const [whatsNew, setWhatsNew] = useState(editingApp?.whatsNew || '');
  const [releaseNotes, setReleaseNotes] = useState(
    editingApp?.releaseNotes || ''
  );
  const [keyFeatures, setKeyFeatures] = useState<string[]>(
    editingApp?.keyFeatures || []
  );
  const [featureInput, setFeatureInput] = useState('');
  const [permissionsInfo, setPermissionsInfo] = useState<string[]>(
    editingApp?.permissionsInfo || []
  );
  const [permInput, setPermInput] = useState('');

  // Publishing controls
  const [featured, setFeatured] = useState(editingApp?.featured ?? false);
  const [showPreviousVersions, setShowPreviousVersions] = useState(
    editingApp?.showPreviousVersions ?? true
  );
  const [status, setStatus] = useState<AppStatus>(
    editingApp?.status || 'draft'
  );
  const [scheduledDate, setScheduledDate] = useState(
    editingApp?.scheduledPublishAt
      ? editingApp.scheduledPublishAt.toISOString().slice(0, 16)
      : ''
  );

  // Upload & form states
  const [apkProgress, setApkProgress] = useState<number | null>(null);
  const apkUploadRef = useRef<UploadHandle | null>(null);
  const [mediaBusy, setMediaBusy] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [manifestExtracted, setManifestExtracted] = useState(false);
  const [confirmPublishOpen, setConfirmPublishOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleApkSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);

    if (!file.name.toLowerCase().endsWith('.apk')) {
      setError('Only Android .apk packages are accepted.');
      return;
    }

    const token = await getIdToken();
    if (!token) {
      setError('Authentication session expired. Please sign in again.');
      return;
    }

    setApkProgress(0);
    const handle = uploadFileWithProgress(
      '/api/admin/upload-apk',
      'apk',
      file,
      token,
      (pct) => setApkProgress(pct)
    );
    apkUploadRef.current = handle;

    try {
      const result = await handle.promise;
      setApkStorageId(String(result.storageId || ''));
      setApkFileName(String(result.originalFileName || file.name));
      setApkSizeBytes(Number(result.sizeBytes) || file.size);
      setApkSha256(String(result.sha256 || ''));
      setApkVerifiedZip(Boolean(result.validZipArchive && result.hasAndroidManifest));

      const manifest = result.manifest as
        | {
            parsed?: boolean;
            packageName?: string;
            versionName?: string;
            versionCode?: number;
            minSdkVersion?: number;
            targetSdkVersion?: number;
          }
        | undefined;

      if (manifest?.parsed) {
        setManifestExtracted(true);
        if (manifest.packageName) setPackageName(manifest.packageName);
        if (manifest.versionName) setVersionName(manifest.versionName);
        if (typeof manifest.versionCode === 'number' && manifest.versionCode >= 1) {
          setVersionCode(manifest.versionCode);
        }
        const minLbl = sdkToAndroidLabel(manifest.minSdkVersion);
        const tgtLbl = sdkToAndroidLabel(manifest.targetSdkVersion);
        if (minLbl) setMinAndroid(minLbl);
        if (tgtLbl) setTargetAndroid(tgtLbl);
      } else {
        setManifestExtracted(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'APK upload failed.');
    } finally {
      setApkProgress(null);
      apkUploadRef.current = null;
    }
  };

  const handleMediaUpload = async (
    target: 'icon' | 'cover' | 'screenshot',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);

    if (target === 'screenshot' && screenshots.length >= 10) {
      setError('Maximum of 10 screenshots allowed per application.');
      return;
    }

    const token = await getIdToken();
    if (!token) {
      setError('Authentication expired. Please sign in again.');
      return;
    }

    setMediaBusy(target);
    const handle = uploadFileWithProgress(
      '/api/admin/upload-media',
      'image',
      file,
      token,
      () => {}
    );

    try {
      const result = await handle.promise;
      const url = String(result.url || '');
      if (!url) throw new Error('Invalid media upload response.');
      if (target === 'icon') setIconUrl(url);
      else if (target === 'cover') setCoverUrl(url);
      else {
        setScreenshots((prev) => [...prev, url]);
        setScreenshotAlts((prev) => [
          ...prev,
          `${title || 'App'} screen ${prev.length + 1}`,
        ]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setMediaBusy(null);
    }
  };

  const moveScreenshot = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= screenshots.length) return;
    const nextUrls = [...screenshots];
    const nextAlts = [...screenshotAlts];
    [nextUrls[idx], nextUrls[nextIdx]] = [nextUrls[nextIdx], nextUrls[idx]];
    [nextAlts[idx], nextAlts[nextIdx]] = [nextAlts[nextIdx], nextAlts[idx]];
    setScreenshots(nextUrls);
    setScreenshotAlts(nextAlts);
  };

  const removeScreenshot = (idx: number) => {
    setScreenshots((prev) => prev.filter((_, i) => i !== idx));
    setScreenshotAlts((prev) => prev.filter((_, i) => i !== idx));
  };

  const saveApplication = async (overrideStatus?: AppStatus) => {
    if (!user) return;
    setError(null);

    const targetStatus = overrideStatus || status;
    const tTitle = title.trim();
    const tSlug = (slug.trim() || slugify(tTitle)).toLowerCase();
    const tPkg = packageName.trim();
    const tShort = shortDesc.trim();
    const tFull = fullDesc.trim();
    const tVerName = versionName.trim();
    const tVerCode = Number(versionCode);

    if (
      tTitle.length < VALIDATION_LIMITS.app.titleMin ||
      tTitle.length > VALIDATION_LIMITS.app.titleMax
    ) {
      setError('Application Name must be 2–100 characters.');
      return;
    }
    if (!SLUG_REGEX.test(tSlug) || tSlug.length < 2) {
      setError('URL slug must contain lowercase letters, digits, or hyphens.');
      return;
    }
    if (
      existingApps.some(
        (other) =>
          other.id !== editingApp?.id && other.slug.toLowerCase() === tSlug
      )
    ) {
      setError(`Another application already uses URL slug "${tSlug}".`);
      return;
    }
    if (tPkg && !PACKAGE_REGEX.test(tPkg)) {
      setError('Package Name must look like com.ltapps.example.');
      return;
    }
    if (
      tPkg &&
      existingApps.some(
        (other) =>
          other.id !== editingApp?.id &&
          (other.packageName || '').toLowerCase() === tPkg.toLowerCase()
      )
    ) {
      setError(
        `Duplicate Package Name "${tPkg}": another LT APPS listing already owns this Android package ID.`
      );
      return;
    }
    if (tShort.length < 10 || tShort.length > VALIDATION_LIMITS.app.shortMax) {
      setError('Short Description must be 10–200 characters.');
      return;
    }
    if (tFull.length < 10 || tFull.length > VALIDATION_LIMITS.app.fullMax) {
      setError('Full Description must be 10–4000 characters.');
      return;
    }

    // Strict pre-publish validation: cannot publish without valid APK & metadata
    if (targetStatus === 'published' || targetStatus === 'scheduled') {
      if (!tPkg) {
        setError('Package Name is required before publishing.');
        return;
      }
      if (!tVerName || !tVerCode || tVerCode < 1) {
        setError('Valid Version Name and Version Code (>= 1) are required to publish.');
        return;
      }
      if (!apkStorageId || !apkSizeBytes || !apkSha256) {
        setError(
          'An uploaded & verified APK binary is required before publishing. Save as Draft if the APK is not ready yet.'
        );
        return;
      }
    }

    let scheduledTimestamp: Timestamp | null = null;
    if (targetStatus === 'scheduled') {
      if (!scheduledDate) {
        setError('Select a scheduled publish date and time.');
        return;
      }
      scheduledTimestamp = Timestamp.fromDate(new Date(scheduledDate));
    }

    setSaving(true);
    try {
      const appId = editingApp?.id || createDocId('app');
      const apkChanged =
        Boolean(apkStorageId) &&
        (apkStorageId !== editingApp?.apkStorageId ||
          tVerCode !== editingApp?.currentVersionCode);

      let activeVersionId = editingApp?.activeVersionId || '';
      if (apkStorageId && (apkChanged || !activeVersionId)) {
        activeVersionId = createDocId('ver');
      }

      const appPayload: Record<string, unknown> = {
        title: tTitle,
        slug: tSlug,
        packageName: tPkg,
        category,
        shortDescription: tShort,
        fullDescription: tFull,
        summary: tShort,
        imageKey,
        iconUrl,
        coverUrl,
        screenshots,
        screenshotAlts,
        currentVersionName: tVerName,
        currentVersionCode: tVerCode,
        activeVersionId,
        apkStorageId,
        apkFileName,
        apkSizeBytes,
        apkSha256,
        apkVerifiedZip,
        minAndroidVersion: minAndroid.trim(),
        targetAndroidVersion: targetAndroid.trim(),
        whatsNew: whatsNew.trim(),
        keyFeatures,
        permissionsInfo,
        releaseNotes: releaseNotes.trim(),
        showPreviousVersions,
        status: targetStatus,
        featured,
        releaseYear: new Date().getFullYear(),
        scheduledPublishAt: scheduledTimestamp,
        publishedAt:
          targetStatus === 'published'
            ? editingApp?.publishedAt
              ? Timestamp.fromDate(editingApp.publishedAt)
              : serverTimestamp()
            : null,
        updatedAt: serverTimestamp(),
      };

      if (editingApp) {
        await updateDoc(doc(db, 'apps', appId), appPayload).catch((err) =>
          handleFirestoreError(err, OperationType.UPDATE, `apps/${appId}`)
        );
      } else {
        await setDoc(doc(db, 'apps', appId), {
          ...appPayload,
          ownerId: user.uid,
          createdAt: serverTimestamp(),
        }).catch((err) =>
          handleFirestoreError(err, OperationType.CREATE, `apps/${appId}`)
        );
      }

      // Create corresponding release version entry if APK was attached/updated
      if (apkStorageId && activeVersionId && (apkChanged || !editingApp)) {
        await setDoc(doc(db, 'app_versions', activeVersionId), {
          appId,
          versionName: tVerName || '1.0.0',
          versionCode: Math.max(1, tVerCode || 1),
          minAndroidVersion: minAndroid.trim(),
          targetAndroidVersion: targetAndroid.trim(),
          releaseNotes: releaseNotes.trim(),
          whatsNew: whatsNew.trim(),
          apkStorageId,
          apkFileName,
          apkSizeBytes,
          apkSha256,
          apkVerifiedZip,
          status: targetStatus === 'published' ? 'active' : 'draft',
          ownerId: user.uid,
          publishedAt: targetStatus === 'published' ? serverTimestamp() : null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch((err) =>
          handleFirestoreError(
            err,
            OperationType.CREATE,
            `app_versions/${activeVersionId}`
          )
        );
      }

      await logAdminActivity(user, {
        action: editingApp
          ? targetStatus === 'published'
            ? 'APP_PUBLISHED_UPDATE'
            : 'APP_EDITED'
          : targetStatus === 'published'
          ? 'APP_CREATED_PUBLISHED'
          : 'APP_CREATED_DRAFT',
        targetType: 'app',
        targetId: appId,
        summary: `${editingApp ? 'Updated' : 'Created'} "${tTitle}" (${targetStatus}${
          tVerName ? ` · v${tVerName}` : ''
        })`,
      });

      await onSaved(
        `${editingApp ? 'Updated' : 'Created'} "${tTitle}" (${targetStatus}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save application.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="max-w-4xl w-full bg-[#0B0F19] border border-white/15 rounded-2xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="font-display text-lg font-bold text-white">
              {editingApp ? `Edit ${editingApp.title}` : 'Publish New Android App'}
            </h2>
            <p className="text-xs text-slate-400">
              Owner-only publishing workflow · APK binaries are verified and stored privately
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPreviewOpen((p) => !p)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 glass-panel rounded-lg hover:bg-white/10 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              {previewOpen ? 'Back to Editor' : 'Preview'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close app editor"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-8">
          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-950/60 border border-red-500/35 text-red-200 text-xs sm:text-sm"
            >
              {error}
            </div>
          )}

          {previewOpen ? (
            <div className="glass-panel rounded-2xl p-6 space-y-5">
              <div className="text-xs font-medium text-blue-400">
                Public Storefront Preview
              </div>
              <div className="flex items-start gap-4">
                <div className="w-16 h-16 rounded-2xl bg-slate-900 border border-white/10 overflow-hidden shrink-0">
                  <StudioMedia
                    src={iconUrl}
                    imageKey={imageKey}
                    alt="Preview icon"
                    className="w-full h-full object-contain p-1"
                  />
                </div>
                <div>
                  <div className="text-xs text-slate-400">
                    {category} · Developer: LT APPS · {packageName || 'com.ltapps.app'}
                  </div>
                  <h3 className="font-display text-2xl font-bold text-white mt-1">
                    {title || 'Untitled Application'}
                  </h3>
                  <p className="text-sm text-slate-300 mt-1">
                    {shortDesc || 'Short description preview'}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-white/10 text-xs">
                <div>
                  <span className="text-slate-400 block">Version</span>
                  <span className="font-mono text-white">
                    v{versionName || '1.0.0'} ({versionCode || 1})
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">APK Size</span>
                  <span className="font-mono text-white">
                    {formatBytes(apkSizeBytes)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Min Android</span>
                  <span className="text-white">{minAndroid || '—'}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Status</span>
                  <span className="text-blue-300 capitalize">{status}</span>
                </div>
              </div>
              <p className="text-sm text-slate-300 whitespace-pre-wrap pt-2">
                {fullDesc}
              </p>
            </div>
          ) : (
            <>
              {/* 1. Core Application Details */}
              <section className="space-y-4">
                <h3 className="font-display text-sm font-semibold text-white border-b border-white/10 pb-2">
                  1. Application Identity & Descriptions
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Application Name *
                    </label>
                    <input
                      type="text"
                      value={title}
                      maxLength={VALIDATION_LIMITS.app.titleMax}
                      onChange={(e) => {
                        setTitle(e.target.value);
                        if (!editingApp) setSlug(slugify(e.target.value));
                      }}
                      placeholder="Pulse Focus"
                      className="w-full px-3 py-2 text-sm glass-input rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Package Name *
                    </label>
                    <input
                      type="text"
                      value={packageName}
                      maxLength={VALIDATION_LIMITS.app.packageMax}
                      onChange={(e) => setPackageName(e.target.value)}
                      placeholder="com.ltapps.pulsefocus"
                      className="w-full px-3 py-2 text-sm font-mono glass-input rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      URL Slug *
                    </label>
                    <input
                      type="text"
                      value={slug}
                      maxLength={VALIDATION_LIMITS.app.slugMax}
                      onChange={(e) => setSlug(e.target.value)}
                      placeholder="pulse-focus"
                      className="w-full px-3 py-2 text-sm font-mono glass-input rounded-xl"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Category *
                    </label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full px-3 py-2 text-sm glass-input rounded-xl"
                    >
                      {categoryChoices.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Fallback Cover Artwork
                    </label>
                    <select
                      value={imageKey}
                      onChange={(e) =>
                        setImageKey(e.target.value as AppImageKey)
                      }
                      className="w-full px-3 py-2 text-sm glass-input rounded-xl"
                    >
                      {APP_IMAGE_KEYS.map((k) => (
                        <option key={k.key} value={k.key}>
                          {k.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Short Description * (max 200 chars)
                  </label>
                  <input
                    type="text"
                    value={shortDesc}
                    maxLength={VALIDATION_LIMITS.app.shortMax}
                    onChange={(e) => setShortDesc(e.target.value)}
                    placeholder="Minimalist Android productivity suite built for zero-distraction workflows."
                    className="w-full px-3 py-2 text-sm glass-input rounded-xl"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Full Description *
                  </label>
                  <textarea
                    rows={4}
                    value={fullDesc}
                    maxLength={VALIDATION_LIMITS.app.fullMax}
                    onChange={(e) => setFullDesc(e.target.value)}
                    placeholder="Detailed description of architecture, capabilities, offline support, and privacy approach..."
                    className="w-full px-3 py-2 text-sm glass-input rounded-xl"
                  />
                </div>
              </section>

              {/* 2. APK Upload & Android Metadata */}
              <section className="space-y-4">
                <h3 className="font-display text-sm font-semibold text-white border-b border-white/10 pb-2">
                  2. Android APK Package & Version Metadata
                </h3>

                <div className="glass-surface rounded-xl p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <FileArchive className="w-5 h-5 text-blue-400 shrink-0" />
                      <div>
                        <div className="text-sm font-medium text-white">
                          {apkFileName || 'No APK binary attached yet'}
                        </div>
                        <div className="text-xs text-slate-400 font-mono tabular-nums">
                          {apkSizeBytes
                            ? `${formatBytes(apkSizeBytes)} · SHA-256: ${apkSha256.slice(0, 16)}...`
                            : 'Accepts .apk files up to 150 MB'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {apkProgress !== null ? (
                        <button
                          type="button"
                          onClick={() => apkUploadRef.current?.cancel()}
                          className="px-3 py-1.5 text-xs font-medium text-red-300 bg-red-950/60 border border-red-500/30 rounded-lg cursor-pointer"
                        >
                          Cancel ({apkProgress}%)
                        </button>
                      ) : (
                        <label className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-500 cursor-pointer">
                          <Upload className="w-3.5 h-3.5" />
                          {apkStorageId ? 'Replace APK' : 'Upload APK'}
                          <input
                            type="file"
                            accept=".apk"
                            onChange={handleApkSelect}
                            className="hidden"
                          />
                        </label>
                      )}
                    </div>
                  </div>

                  {apkProgress !== null && (
                    <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-500 transition-all"
                        style={{ width: `${apkProgress}%` }}
                      />
                    </div>
                  )}

                  {apkVerifiedZip && (
                    <div className="flex items-center gap-2 text-xs text-emerald-300">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>
                        {manifestExtracted
                          ? 'Server-verified ZIP structure, AndroidManifest.xml metadata (package/version/SDK), byte size, and SHA-256 digest.'
                          : 'Server-verified ZIP structure, AndroidManifest.xml presence, byte size, and SHA-256 digest. Manifest fields below are owner-entered.'}
                      </span>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Version Name (Owner-Entered)
                    </label>
                    <input
                      type="text"
                      value={versionName}
                      onChange={(e) => setVersionName(e.target.value)}
                      placeholder="1.0.0"
                      className="w-full px-3 py-2 text-sm font-mono glass-input rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Version Code (Owner-Entered)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={versionCode}
                      onChange={(e) => setVersionCode(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums glass-input rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Min Android Version
                    </label>
                    <input
                      type="text"
                      value={minAndroid}
                      onChange={(e) => setMinAndroid(e.target.value)}
                      placeholder="Android 8.0+"
                      className="w-full px-3 py-2 text-sm glass-input rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Target Android Version
                    </label>
                    <input
                      type="text"
                      value={targetAndroid}
                      onChange={(e) => setTargetAndroid(e.target.value)}
                      placeholder="Android 15"
                      className="w-full px-3 py-2 text-sm glass-input rounded-xl"
                    />
                  </div>
                </div>
              </section>

              {/* 3. Media & Screenshot Manager */}
              <section className="space-y-4">
                <h3 className="font-display text-sm font-semibold text-white border-b border-white/10 pb-2">
                  3. App Icon, Cover Image & Screenshots
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="glass-surface rounded-xl p-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-12 h-12 rounded-xl bg-slate-900 border border-white/10 overflow-hidden shrink-0">
                        {iconUrl && (
                          <img
                            src={iconUrl}
                            alt="App icon"
                            className="w-full h-full object-contain p-1"
                          />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-white">
                          App Icon (1:1 PNG/WebP)
                        </div>
                        <div className="text-xs text-slate-400 truncate">
                          {iconUrl ? 'Uploaded' : 'Optional custom icon'}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {iconUrl && (
                        <button
                          type="button"
                          onClick={() => setIconUrl('')}
                          className="p-1.5 text-slate-400 hover:text-red-300 cursor-pointer"
                          aria-label="Remove icon"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                      <label className="px-3 py-1.5 text-xs font-medium text-white bg-white/10 rounded-lg hover:bg-white/20 cursor-pointer">
                        {mediaBusy === 'icon' ? '...' : 'Upload'}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(e) => handleMediaUpload('icon', e)}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="glass-surface rounded-xl p-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-16 h-12 rounded-lg bg-slate-900 border border-white/10 overflow-hidden shrink-0">
                        {coverUrl && (
                          <img
                            src={coverUrl}
                            alt="Cover banner"
                            className="w-full h-full object-cover"
                          />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-white">
                          Cover Image (16:9)
                        </div>
                        <div className="text-xs text-slate-400 truncate">
                          {coverUrl ? 'Uploaded' : 'Uses fallback artwork'}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {coverUrl && (
                        <button
                          type="button"
                          onClick={() => setCoverUrl('')}
                          className="p-1.5 text-slate-400 hover:text-red-300 cursor-pointer"
                          aria-label="Remove cover"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                      <label className="px-3 py-1.5 text-xs font-medium text-white bg-white/10 rounded-lg hover:bg-white/20 cursor-pointer">
                        {mediaBusy === 'cover' ? '...' : 'Upload'}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(e) => handleMediaUpload('cover', e)}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-300">
                      Screenshots ({screenshots.length}/10)
                    </span>
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-300 bg-white/[0.06] border border-white/10 rounded-lg hover:bg-white/10 cursor-pointer">
                      <ImagePlus className="w-3.5 h-3.5" />
                      {mediaBusy === 'screenshot'
                        ? 'Uploading...'
                        : 'Add Screenshot'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => handleMediaUpload('screenshot', e)}
                        className="hidden"
                      />
                    </label>
                  </div>

                  {screenshots.length > 0 && (
                    <div className="space-y-2">
                      {screenshots.map((url, idx) => (
                        <div
                          key={`${url}-${idx}`}
                          className="glass-surface rounded-xl p-2.5 flex items-center gap-3"
                        >
                          <img
                            src={url}
                            alt={screenshotAlts[idx] || ''}
                            className="w-10 h-14 object-cover rounded border border-white/10 shrink-0"
                          />
                          <input
                            type="text"
                            value={screenshotAlts[idx] || ''}
                            onChange={(e) => {
                              const next = [...screenshotAlts];
                              next[idx] = e.target.value;
                              setScreenshotAlts(next);
                            }}
                            placeholder="Alt text description"
                            className="flex-1 px-2.5 py-1.5 text-xs glass-input rounded-lg"
                          />
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => moveScreenshot(idx, -1)}
                              disabled={idx === 0}
                              className="p-1.5 text-slate-400 hover:text-white disabled:opacity-30 cursor-pointer"
                              aria-label="Move screenshot up"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveScreenshot(idx, 1)}
                              disabled={idx === screenshots.length - 1}
                              className="p-1.5 text-slate-400 hover:text-white disabled:opacity-30 cursor-pointer"
                              aria-label="Move screenshot down"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeScreenshot(idx)}
                              className="p-1.5 text-slate-400 hover:text-red-300 cursor-pointer"
                              aria-label="Delete screenshot"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>

              {/* 4. Features, Permissions & Release Notes */}
              <section className="space-y-4">
                <h3 className="font-display text-sm font-semibold text-white border-b border-white/10 pb-2">
                  4. Release Notes, Features & Permissions
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      What&apos;s New
                    </label>
                    <textarea
                      rows={3}
                      value={whatsNew}
                      maxLength={VALIDATION_LIMITS.app.whatsNewMax}
                      onChange={(e) => setWhatsNew(e.target.value)}
                      placeholder="Highlights in this release..."
                      className="w-full px-3 py-2 text-sm glass-input rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Release Notes
                    </label>
                    <textarea
                      rows={3}
                      value={releaseNotes}
                      maxLength={VALIDATION_LIMITS.app.releaseNotesMax}
                      onChange={(e) => setReleaseNotes(e.target.value)}
                      placeholder="Changelog or technical notes..."
                      className="w-full px-3 py-2 text-sm glass-input rounded-xl"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Key Features */}
                  <div className="space-y-2">
                    <label className="block text-xs font-medium text-slate-300">
                      Key Features ({keyFeatures.length}/12)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={featureInput}
                        onChange={(e) => setFeatureInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (featureInput.trim() && keyFeatures.length < 12) {
                              setKeyFeatures((p) => [...p, featureInput.trim()]);
                              setFeatureInput('');
                            }
                          }
                        }}
                        placeholder="Add key feature..."
                        className="flex-1 px-3 py-1.5 text-xs glass-input rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (featureInput.trim() && keyFeatures.length < 12) {
                            setKeyFeatures((p) => [...p, featureInput.trim()]);
                            setFeatureInput('');
                          }
                        }}
                        className="px-3 py-1.5 text-xs font-medium bg-white/10 text-white rounded-lg cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <ul className="space-y-1">
                      {keyFeatures.map((f, i) => (
                        <li
                          key={i}
                          className="flex items-center justify-between gap-2 text-xs text-slate-300 bg-white/[0.03] px-2.5 py-1.5 rounded-lg"
                        >
                          <span className="truncate">{f}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setKeyFeatures((p) => p.filter((_, idx) => idx !== i))
                            }
                            className="text-slate-400 hover:text-red-300 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Permissions Info */}
                  <div className="space-y-2">
                    <label className="block text-xs font-medium text-slate-300">
                      Permissions Disclosure ({permissionsInfo.length}/20)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={permInput}
                        onChange={(e) => setPermInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (permInput.trim() && permissionsInfo.length < 20) {
                              setPermissionsInfo((p) => [...p, permInput.trim()]);
                              setPermInput('');
                            }
                          }
                        }}
                        placeholder="e.g. INTERNET — Syncs release metadata"
                        className="flex-1 px-3 py-1.5 text-xs glass-input rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (permInput.trim() && permissionsInfo.length < 20) {
                            setPermissionsInfo((p) => [...p, permInput.trim()]);
                            setPermInput('');
                          }
                        }}
                        className="px-3 py-1.5 text-xs font-medium bg-white/10 text-white rounded-lg cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <ul className="space-y-1">
                      {permissionsInfo.map((pItem, i) => (
                        <li
                          key={i}
                          className="flex items-center justify-between gap-2 text-xs text-slate-300 bg-white/[0.03] px-2.5 py-1.5 rounded-lg"
                        >
                          <span className="truncate">{pItem}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setPermissionsInfo((p) =>
                                p.filter((_, idx) => idx !== i)
                              )
                            }
                            className="text-slate-400 hover:text-red-300 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </section>

              {/* 5. Publication Options */}
              <section className="space-y-4">
                <h3 className="font-display text-sm font-semibold text-white border-b border-white/10 pb-2">
                  5. Publication Settings
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Publication Status
                    </label>
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value as AppStatus)}
                      className="w-full px-3 py-2 text-sm glass-input rounded-xl"
                    >
                      <option value="draft">Draft (Private)</option>
                      <option value="published">Published (Public)</option>
                      <option value="scheduled">Scheduled (Private until published)</option>
                      <option value="archived">Archived (Hidden)</option>
                    </select>
                  </div>

                  {status === 'scheduled' && (
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">
                        Scheduled Date & Time
                      </label>
                      <input
                        type="datetime-local"
                        value={scheduledDate}
                        onChange={(e) => setScheduledDate(e.target.value)}
                        className="w-full px-3 py-2 text-sm glass-input rounded-xl"
                      />
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-6 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs sm:text-sm text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={featured}
                      onChange={(e) => setFeatured(e.target.checked)}
                      className="rounded border-white/20 bg-slate-900 text-blue-600"
                    />
                    <span>Featured application on Home page</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs sm:text-sm text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showPreviousVersions}
                      onChange={(e) => setShowPreviousVersions(e.target.checked)}
                      className="rounded border-white/20 bg-slate-900 text-blue-600"
                    />
                    <span>Allow public downloads of archived versions</span>
                  </label>
                </div>
              </section>
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-white/10 bg-black/40 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs sm:text-sm font-medium text-slate-300 hover:text-white cursor-pointer"
          >
            Cancel
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            {status !== 'draft' && status !== 'published' && (
              <button
                type="button"
                disabled={saving}
                onClick={() => saveApplication(status)}
                className="px-4 py-2 text-xs sm:text-sm font-medium text-amber-200 bg-amber-500/15 border border-amber-500/30 rounded-xl hover:bg-amber-500/25 disabled:opacity-50 cursor-pointer capitalize"
              >
                Save as {status}
              </button>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => saveApplication('draft')}
              className="px-4 py-2 text-xs sm:text-sm font-medium text-slate-200 glass-panel rounded-xl hover:bg-white/10 disabled:opacity-50 cursor-pointer"
            >
              Save as Draft
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => setConfirmPublishOpen(true)}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              {saving ? 'Saving...' : 'Publish Now'}
            </button>
          </div>
        </div>
      </div>

      {confirmPublishOpen && (
        <div
          className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => !saving && setConfirmPublishOpen(false)}
        >
          <div
            className="max-w-md w-full bg-[#0B0F19] border border-white/15 rounded-2xl p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-lg font-bold text-white">
              Confirm Public Release
            </h3>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Publishing makes <span className="font-semibold text-white">{title || 'this app'}</span> ({packageName || 'no package'} · v{versionName || '—'}) publicly visible and enables APK downloads on LT APPS.
            </p>
            {apkSha256 && (
              <div className="p-3 rounded-xl bg-black/40 border border-white/10 font-mono text-xs text-slate-300 break-all">
                SHA-256: {apkSha256}
              </div>
            )}
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmPublishOpen(false)}
                className="px-4 py-2 text-xs sm:text-sm font-medium text-slate-300 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  setConfirmPublishOpen(false);
                  await saveApplication('published');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                Confirm &amp; Publish
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
