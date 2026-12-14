import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  FileArchive,
  History,
  RotateCcw,
  ShieldCheck,
  Slash,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { apiUrl } from '../../lib/api';
import { logAdminActivity } from '../../lib/activityLog';
import { useAuth } from '../../context/AuthContext';
import {
  AppItem,
  AppVersion,
  createDocId,
  formatBytes,
} from '../../types/models';
import {
  formatShortDate,
  StatusLabel,
  toDate,
  UploadHandle,
  uploadFileWithProgress,
} from './AdminHelpers';

interface VersionsManagerProps {
  apps: AppItem[];
  onRefreshParent: () => Promise<void>;
  onBanner: (type: 'success' | 'error', text: string) => void;
}

export function VersionsManager({
  apps,
  onRefreshParent,
  onBanner,
}: VersionsManagerProps) {
  const { user, getIdToken } = useAuth();
  const [selectedAppId, setSelectedAppId] = useState<string>(apps[0]?.id || '');
  const [versions, setVersions] = useState<AppVersion[]>([]);
  const [loading, setLoading] = useState(false);

  // New version staging form
  const [verName, setVerName] = useState('');
  const [verCode, setVerCode] = useState(2);
  const [minAndroid, setMinAndroid] = useState('Android 8.0 (API 26)');
  const [targetAndroid, setTargetAndroid] = useState('Android 15 (API 35)');
  const [whatsNew, setWhatsNew] = useState('');
  const [releaseNotes, setReleaseNotes] = useState('');
  const [apkStorageId, setApkStorageId] = useState('');
  const [apkFileName, setApkFileName] = useState('');
  const [apkSizeBytes, setApkSizeBytes] = useState(0);
  const [apkSha256, setApkSha256] = useState('');
  const [apkVerifiedZip, setApkVerifiedZip] = useState(false);

  const [progress, setProgress] = useState<number | null>(null);
  const uploadRef = useRef<UploadHandle | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [confirmVersion, setConfirmVersion] = useState<AppVersion | null>(null);

  useEffect(() => {
    if (!selectedAppId && apps.length > 0) {
      setSelectedAppId(apps[0].id);
    }
  }, [apps, selectedAppId]);

  const selectedApp = apps.find((a) => a.id === selectedAppId) || null;

  const loadVersions = useCallback(async () => {
    if (!selectedAppId) {
      setVersions([]);
      return;
    }
    setLoading(true);
    try {
      const snap = await getDocs(
        query(
          collection(db, 'app_versions'),
          where('appId', '==', selectedAppId),
          limit(40)
        )
      ).catch((err) =>
        handleFirestoreError(err, OperationType.LIST, 'app_versions')
      );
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
          status: (data.status as AppVersion['status']) || 'draft',
          ownerId: String(data.ownerId || ''),
          publishedAt: toDate(data.publishedAt),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      list.sort((a, b) => b.versionCode - a.versionCode);
      setVersions(list);
      const maxCode = list.reduce((m, v) => Math.max(m, v.versionCode), 0);
      setVerCode(maxCode + 1);
    } catch (err) {
      onBanner(
        'error',
        err instanceof Error ? err.message : 'Unable to load versions.'
      );
    } finally {
      setLoading(false);
    }
  }, [selectedAppId, onBanner]);

  useEffect(() => {
    loadVersions();
  }, [loadVersions]);

  const handleUploadApk = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.apk')) {
      onBanner('error', 'Only Android .apk files are accepted.');
      return;
    }
    const token = await getIdToken();
    if (!token) {
      onBanner('error', 'Authentication expired. Please sign in again.');
      return;
    }

    setProgress(0);
    const handle = uploadFileWithProgress(
      '/api/admin/upload-apk',
      'apk',
      file,
      token,
      (p) => setProgress(p)
    );
    uploadRef.current = handle;
    try {
      const res = await handle.promise;
      const manifest = res.manifest as
        | {
            parsed?: boolean;
            packageName?: string;
            versionName?: string;
            versionCode?: number;
            minSdkVersion?: number;
            targetSdkVersion?: number;
          }
        | undefined;

      if (
        manifest?.parsed &&
        manifest.packageName &&
        selectedApp?.packageName &&
        manifest.packageName !== selectedApp.packageName
      ) {
        onBanner(
          'error',
          `Uploaded APK package (${manifest.packageName}) does not match ${selectedApp.title} (${selectedApp.packageName}).`
        );
      }

      setApkStorageId(String(res.storageId || ''));
      setApkFileName(String(res.originalFileName || file.name));
      setApkSizeBytes(Number(res.sizeBytes) || file.size);
      setApkSha256(String(res.sha256 || ''));
      setApkVerifiedZip(Boolean(res.validZipArchive && res.hasAndroidManifest));

      if (manifest?.parsed) {
        if (manifest.versionName) setVerName(manifest.versionName);
        if (typeof manifest.versionCode === 'number' && manifest.versionCode >= 1) {
          setVerCode(manifest.versionCode);
        }
        if (manifest.minSdkVersion) {
          setMinAndroid(`Android API ${manifest.minSdkVersion}`);
        }
        if (manifest.targetSdkVersion) {
          setTargetAndroid(`Android API ${manifest.targetSdkVersion}`);
        }
      }
    } catch (err) {
      onBanner('error', err instanceof Error ? err.message : 'APK upload failed.');
    } finally {
      setProgress(null);
      uploadRef.current = null;
    }
  };

  const handleStageDraftVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedApp) return;
    if (!apkStorageId || !apkSizeBytes || !apkSha256) {
      onBanner('error', 'Upload and verify an APK file first.');
      return;
    }
    if (!verName.trim() || verCode < 1) {
      onBanner('error', 'Enter a valid Version Name and Version Code.');
      return;
    }

    setSavingDraft(true);
    try {
      const versionId = createDocId('ver');
      await setDoc(doc(db, 'app_versions', versionId), {
        appId: selectedApp.id,
        versionName: verName.trim(),
        versionCode: Number(verCode),
        minAndroidVersion: minAndroid.trim(),
        targetAndroidVersion: targetAndroid.trim(),
        whatsNew: whatsNew.trim(),
        releaseNotes: releaseNotes.trim(),
        apkStorageId,
        apkFileName,
        apkSizeBytes,
        apkSha256,
        apkVerifiedZip,
        status: 'draft',
        ownerId: user.uid,
        publishedAt: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch((err) =>
        handleFirestoreError(err, OperationType.CREATE, `app_versions/${versionId}`)
      );

      await logAdminActivity(user, {
        action: 'VERSION_STAGED',
        targetType: 'app_version',
        targetId: versionId,
        summary: `Staged draft v${verName.trim()} (${verCode}) for ${selectedApp.title}`,
      });

      setVerName('');
      setWhatsNew('');
      setReleaseNotes('');
      setApkStorageId('');
      setApkFileName('');
      setApkSizeBytes(0);
      setApkSha256('');
      setApkVerifiedZip(false);
      onBanner(
        'success',
        'New version staged as Draft. Live release remains untouched until published.'
      );
      await loadVersions();
    } catch (err) {
      onBanner(
        'error',
        err instanceof Error ? err.message : 'Unable to stage version.'
      );
    } finally {
      setSavingDraft(false);
    }
  };

  const handlePublishVersion = async (ver: AppVersion) => {
    if (!user || !selectedApp) return;
    try {
      const batch = writeBatch(db);
      for (const existing of versions) {
        if (existing.id !== ver.id && existing.status === 'active') {
          batch.update(doc(db, 'app_versions', existing.id), {
            status: 'archived',
            updatedAt: serverTimestamp(),
          });
        }
      }
      batch.update(doc(db, 'app_versions', ver.id), {
        status: 'active',
        publishedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'apps', selectedApp.id), {
        activeVersionId: ver.id,
        currentVersionName: ver.versionName,
        currentVersionCode: ver.versionCode,
        apkStorageId: ver.apkStorageId,
        apkFileName: ver.apkFileName,
        apkSizeBytes: ver.apkSizeBytes,
        apkSha256: ver.apkSha256,
        apkVerifiedZip: ver.apkVerifiedZip,
        minAndroidVersion: ver.minAndroidVersion || selectedApp.minAndroidVersion || '',
        targetAndroidVersion:
          ver.targetAndroidVersion || selectedApp.targetAndroidVersion || '',
        whatsNew: ver.whatsNew || selectedApp.whatsNew || '',
        releaseNotes: ver.releaseNotes || selectedApp.releaseNotes || '',
        updatedAt: serverTimestamp(),
      });

      await batch
        .commit()
        .catch((err) =>
          handleFirestoreError(err, OperationType.WRITE, 'app_versions')
        );

      await logAdminActivity(user, {
        action: 'VERSION_PUBLISHED',
        targetType: 'app_version',
        targetId: ver.id,
        summary: `Published v${ver.versionName} (${ver.versionCode}) for ${selectedApp.title}`,
      });

      onBanner(
        'success',
        `Published v${ver.versionName} as the active release for ${selectedApp.title}.`
      );
      await Promise.all([loadVersions(), onRefreshParent()]);
    } catch (err) {
      onBanner(
        'error',
        err instanceof Error ? err.message : 'Unable to publish version.'
      );
    }
  };

  const handleDisableVersion = async (ver: AppVersion) => {
    if (!user || !selectedApp) return;
    if (ver.status === 'active') {
      onBanner(
        'error',
        'Cannot disable the currently active release. Publish or restore another version first.'
      );
      return;
    }
    try {
      await setDoc(
        doc(db, 'app_versions', ver.id),
        { status: 'disabled', updatedAt: serverTimestamp() },
        { merge: true }
      ).catch((err) =>
        handleFirestoreError(err, OperationType.UPDATE, `app_versions/${ver.id}`)
      );
      await logAdminActivity(user, {
        action: 'VERSION_DISABLED',
        targetType: 'app_version',
        targetId: ver.id,
        summary: `Disabled v${ver.versionName} for ${selectedApp.title}`,
      });
      onBanner('success', `Disabled v${ver.versionName}.`);
      await loadVersions();
    } catch (err) {
      onBanner(
        'error',
        err instanceof Error ? err.message : 'Unable to disable version.'
      );
    }
  };

  const handleDeleteVersion = async (ver: AppVersion) => {
    if (!user || !selectedApp) return;
    if (ver.status === 'active') {
      onBanner('error', 'Cannot delete the active published version.');
      return;
    }
    try {
      await deleteDoc(doc(db, 'app_versions', ver.id)).catch((err) =>
        handleFirestoreError(err, OperationType.DELETE, `app_versions/${ver.id}`)
      );
      const token = await getIdToken();
      if (token && ver.apkStorageId) {
        await fetch(apiUrl(`/api/admin/apk/${encodeURIComponent(ver.apkStorageId)}`), {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${token}`,
            'X-LT-Client': 'lt-apps-web',
          },
        }).catch(() => {});
      }
      await logAdminActivity(user, {
        action: 'VERSION_DELETED',
        targetType: 'app_version',
        targetId: ver.id,
        summary: `Removed obsolete v${ver.versionName} from ${selectedApp.title}`,
      });
      onBanner('success', `Deleted version v${ver.versionName}.`);
      await loadVersions();
    } catch (err) {
      onBanner(
        'error',
        err instanceof Error ? err.message : 'Unable to delete version.'
      );
    }
  };

  if (apps.length === 0) {
    return (
      <div className="glass-panel rounded-2xl p-10 text-center text-sm text-slate-400">
        Create an application first to manage APK release versions.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* App Selector */}
      <div className="glass-panel rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <History className="w-5 h-5 text-blue-400 shrink-0" />
          <div>
            <div className="text-sm font-semibold text-white">
              Release Version History
            </div>
            <div className="text-xs text-slate-400">
              Upload-then-publish workflow prevents accidental replacement of live APKs
            </div>
          </div>
        </div>
        <select
          aria-label="Select application"
          value={selectedAppId}
          onChange={(e) => setSelectedAppId(e.target.value)}
          className="px-3.5 py-2 text-sm glass-input rounded-xl min-w-[220px]"
        >
          {apps.map((a) => (
            <option key={a.id} value={a.id}>
              {a.title} ({a.currentVersionName ? `v${a.currentVersionName}` : a.status})
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Stage New APK Version Form */}
        <form
          onSubmit={handleStageDraftVersion}
          className="lg:col-span-5 glass-panel rounded-2xl p-6 space-y-4"
        >
          <h3 className="font-display text-sm font-semibold text-white">
            Stage New APK Version
          </h3>

          <div className="glass-surface rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <FileArchive className="w-4 h-4 text-blue-400 shrink-0" />
                <span className="text-xs text-slate-200 truncate">
                  {apkFileName || 'Select .apk file'}
                </span>
              </div>
              {progress !== null ? (
                <button
                  type="button"
                  onClick={() => uploadRef.current?.cancel()}
                  className="text-xs text-red-300 cursor-pointer"
                >
                  Cancel ({progress}%)
                </button>
              ) : (
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-500 cursor-pointer shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  Upload APK
                  <input
                    type="file"
                    accept=".apk"
                    onChange={handleUploadApk}
                    className="hidden"
                  />
                </label>
              )}
            </div>
            {apkVerifiedZip && (
              <div className="text-xs text-emerald-300 flex items-center gap-1.5 font-mono">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {formatBytes(apkSizeBytes)} · {apkSha256.slice(0, 14)}...
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Version Name *
              </label>
              <input
                type="text"
                required
                value={verName}
                onChange={(e) => setVerName(e.target.value)}
                placeholder="1.1.0"
                className="w-full px-3 py-2 text-sm font-mono glass-input rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Version Code *
              </label>
              <input
                type="number"
                required
                min={1}
                value={verCode}
                onChange={(e) => setVerCode(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums glass-input rounded-xl"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Min Android
              </label>
              <input
                type="text"
                value={minAndroid}
                onChange={(e) => setMinAndroid(e.target.value)}
                className="w-full px-3 py-2 text-xs glass-input rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Target Android
              </label>
              <input
                type="text"
                value={targetAndroid}
                onChange={(e) => setTargetAndroid(e.target.value)}
                className="w-full px-3 py-2 text-xs glass-input rounded-xl"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">
              What&apos;s New
            </label>
            <textarea
              rows={2}
              value={whatsNew}
              onChange={(e) => setWhatsNew(e.target.value)}
              className="w-full px-3 py-2 text-xs glass-input rounded-xl"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">
              Release Notes
            </label>
            <textarea
              rows={2}
              value={releaseNotes}
              onChange={(e) => setReleaseNotes(e.target.value)}
              className="w-full px-3 py-2 text-xs glass-input rounded-xl"
            />
          </div>

          <button
            type="submit"
            disabled={savingDraft || !apkStorageId}
            className="w-full px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
          >
            {savingDraft ? 'Staging...' : 'Stage Draft Version'}
          </button>
        </form>

        {/* Version History Table */}
        <div className="lg:col-span-7 glass-panel rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-white">
              Recorded Releases ({versions.length})
            </h3>
          </div>

          {loading ? (
            <div className="p-6 text-sm text-slate-400">Loading versions...</div>
          ) : versions.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-400">
              No version entries recorded yet for {selectedApp?.title}.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.07]">
              {versions.map((ver) => (
                <div
                  key={ver.id}
                  className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-sm font-semibold text-white tabular-nums">
                        v{ver.versionName} (Code {ver.versionCode})
                      </span>
                      <StatusLabel status={ver.status} />
                    </div>
                    <div className="text-xs text-slate-400 font-mono truncate">
                      {formatBytes(ver.apkSizeBytes)} · {ver.apkFileName} ·{' '}
                      {formatShortDate(ver.publishedAt || ver.createdAt)}
                    </div>
                    {ver.releaseNotes && (
                      <div className="text-xs text-slate-300 line-clamp-1">
                        {ver.releaseNotes}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {ver.status !== 'active' && (
                      <button
                        type="button"
                        onClick={() => setConfirmVersion(ver)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-500 cursor-pointer"
                      >
                        {ver.status === 'archived' ? (
                          <RotateCcw className="w-3 h-3" />
                        ) : (
                          <CheckCircle2 className="w-3 h-3" />
                        )}
                        {ver.status === 'archived' ? 'Restore' : 'Publish'}
                      </button>
                    )}

                    {ver.status !== 'active' && ver.status !== 'disabled' && (
                      <button
                        type="button"
                        onClick={() => handleDisableVersion(ver)}
                        aria-label={`Disable version ${ver.versionName}`}
                        className="p-1.5 text-slate-400 hover:text-amber-300 rounded hover:bg-white/5 cursor-pointer"
                      >
                        <Slash className="w-4 h-4" />
                      </button>
                    )}

                    {ver.status !== 'active' && (
                      <button
                        type="button"
                        onClick={() => handleDeleteVersion(ver)}
                        aria-label={`Delete version ${ver.versionName}`}
                        className="p-1.5 text-slate-400 hover:text-red-300 rounded hover:bg-red-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {confirmVersion && selectedApp && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setConfirmVersion(null)}
        >
          <div
            className="max-w-md w-full bg-[#0B0F19] border border-white/15 rounded-2xl p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-lg font-bold text-white">
              {confirmVersion.status === 'archived'
                ? `Restore v${confirmVersion.versionName}?`
                : `Publish v${confirmVersion.versionName}?`}
            </h3>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              This will make <span className="font-semibold text-white">v{confirmVersion.versionName} (Code {confirmVersion.versionCode})</span> the active APK served for <span className="font-semibold text-white">{selectedApp.title}</span>. Previous active releases remain archived and recoverable.
            </p>
            <div className="p-3 rounded-xl bg-black/40 border border-white/10 font-mono text-xs text-slate-300 break-all">
              SHA-256: {confirmVersion.apkSha256}
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmVersion(null)}
                className="px-4 py-2 text-xs sm:text-sm font-medium text-slate-300 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = confirmVersion;
                  setConfirmVersion(null);
                  await handlePublishVersion(target);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-500 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                Confirm Release Switch
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
