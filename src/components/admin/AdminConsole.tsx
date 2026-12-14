import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Archive,
  ArrowLeft,
  CheckCircle2,
  Download,
  Edit3,
  FolderKanban,
  Globe,
  History,
  Inbox,
  LayoutDashboard,
  Lock,
  LogOut,
  Megaphone,
  Menu,
  Package,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { apiUrl } from '../../lib/api';
import { logAdminActivity } from '../../lib/activityLog';
import { useSeoMetadata } from '../../lib/seo';
import { useAuth } from '../../context/AuthContext';
import {
  AdminActivity,
  Announcement,
  AppImageKey,
  AppItem,
  AppStatus,
  Category,
  DEFAULT_SITE_CONFIG,
  formatBytes,
  Inquiry,
  SiteConfig,
  StorageStats,
} from '../../types/models';
import { StudioMedia } from '../StudioMedia';
import { formatDateTime, formatShortDate, StatusLabel, toDate } from './AdminHelpers';
import { AppEditorModal } from './AppEditorModal';
import { VersionsManager } from './VersionsManager';
import {
  ActivityLogsView,
  AnnouncementsManager,
  CategoriesManager,
  CmsSettingsManager,
  InquiriesManager,
  SecurityBackupsView,
  ServerAuditSnapshot,
} from './AdminSubViews';

type AdminTab =
  | 'overview'
  | 'apps'
  | 'versions'
  | 'categories'
  | 'announcements'
  | 'inquiries'
  | 'cms'
  | 'activity'
  | 'security';

interface AdminConsoleProps {
  onBackToSite: () => void;
}

export default function AdminConsole({ onBackToSite }: AdminConsoleProps) {
  const {
    authReady,
    user,
    isAdmin,
    serverVerified,
    adminChecking,
    authError,
    getIdToken,
    signInWithGoogle,
    signOutUser,
  } = useAuth();

  useSeoMetadata({
    title: 'Owner Console — LT APPS',
    description: 'Private LT APPS publishing and platform administration console.',
    canonicalPath: '/admin',
  });

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [apps, setApps] = useState<AppItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [activityLogs, setActivityLogs] = useState<AdminActivity[]>([]);
  const [siteConfig, setSiteConfig] = useState<SiteConfig>(DEFAULT_SITE_CONFIG);
  const [storageStats, setStorageStats] = useState<StorageStats | null>(null);
  const [serverAudit, setServerAudit] = useState<ServerAuditSnapshot | null>(null);

  const [loadingData, setLoadingData] = useState(false);
  const [banner, setBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Apps list filters & modals
  const [appSearch, setAppSearch] = useState('');
  const [appStatusFilter, setAppStatusFilter] = useState<'all' | AppStatus>('all');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingApp, setEditingApp] = useState<AppItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AppItem | null>(null);
  const [deletingApp, setDeletingApp] = useState(false);
  const [publishConfirmTarget, setPublishConfirmTarget] = useState<AppItem | null>(null);
  const [publishingConfirm, setPublishingConfirm] = useState(false);

  const pushBanner = useCallback((type: 'success' | 'error', text: string) => {
    setBanner({ type, text });
  }, []);

  const loadAdminData = useCallback(async () => {
    if (!user || !isAdmin || !serverVerified) return;
    setLoadingData(true);
    try {
      const token = await getIdToken();

      const [
        appsSnap,
        catsSnap,
        annSnap,
        inqSnap,
        actSnap,
        cfgSnap,
        statsRes,
        auditRes,
      ] = await Promise.all([
        getDocs(query(collection(db, 'apps'), limit(120))).catch((err) =>
          handleFirestoreError(err, OperationType.LIST, 'apps')
        ),
        getDocs(query(collection(db, 'categories'), limit(60))).catch((err) =>
          handleFirestoreError(err, OperationType.LIST, 'categories')
        ),
        getDocs(query(collection(db, 'announcements'), limit(50))).catch((err) =>
          handleFirestoreError(err, OperationType.LIST, 'announcements')
        ),
        getDocs(query(collection(db, 'inquiries'), limit(120))).catch((err) =>
          handleFirestoreError(err, OperationType.LIST, 'inquiries')
        ),
        getDocs(query(collection(db, 'admin_activity'), limit(120))).catch((err) =>
          handleFirestoreError(err, OperationType.LIST, 'admin_activity')
        ),
        getDoc(doc(db, 'site_config', 'public')).catch(() => null),
        token
          ? fetch(apiUrl('/api/admin/storage-stats'), {
              headers: {
                Authorization: `Bearer ${token}`,
                'X-LT-Client': 'lt-apps-web',
              },
            })
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null)
          : Promise.resolve(null),
        token
          ? fetch(apiUrl('/api/admin/audit-logs'), {
              headers: {
                Authorization: `Bearer ${token}`,
                'X-LT-Client': 'lt-apps-web',
              },
            })
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null)
          : Promise.resolve(null),
      ]);

      const parsedApps: AppItem[] = appsSnap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          title: String(data.title || ''),
          slug: String(data.slug || d.id),
          packageName:
            typeof data.packageName === 'string' ? data.packageName : '',
          category: String(data.category || 'Utilities'),
          categoryId:
            typeof data.categoryId === 'string' ? data.categoryId : '',
          shortDescription:
            typeof data.shortDescription === 'string'
              ? data.shortDescription
              : typeof data.summary === 'string'
              ? data.summary
              : '',
          fullDescription:
            typeof data.fullDescription === 'string'
              ? data.fullDescription
              : typeof data.summary === 'string'
              ? data.summary
              : '',
          summary: typeof data.summary === 'string' ? data.summary : '',
          imageKey: (data.imageKey as AppImageKey) || 'obsidian',
          iconUrl: typeof data.iconUrl === 'string' ? data.iconUrl : '',
          coverUrl: typeof data.coverUrl === 'string' ? data.coverUrl : '',
          screenshots: Array.isArray(data.screenshots) ? data.screenshots : [],
          screenshotAlts: Array.isArray(data.screenshotAlts)
            ? data.screenshotAlts
            : [],
          currentVersionName:
            typeof data.currentVersionName === 'string'
              ? data.currentVersionName
              : '',
          currentVersionCode:
            typeof data.currentVersionCode === 'number'
              ? data.currentVersionCode
              : undefined,
          activeVersionId:
            typeof data.activeVersionId === 'string'
              ? data.activeVersionId
              : '',
          apkStorageId:
            typeof data.apkStorageId === 'string' ? data.apkStorageId : '',
          apkFileName:
            typeof data.apkFileName === 'string' ? data.apkFileName : '',
          apkSizeBytes:
            typeof data.apkSizeBytes === 'number'
              ? data.apkSizeBytes
              : undefined,
          apkSha256: typeof data.apkSha256 === 'string' ? data.apkSha256 : '',
          apkVerifiedZip: Boolean(data.apkVerifiedZip),
          minAndroidVersion:
            typeof data.minAndroidVersion === 'string'
              ? data.minAndroidVersion
              : '',
          targetAndroidVersion:
            typeof data.targetAndroidVersion === 'string'
              ? data.targetAndroidVersion
              : '',
          whatsNew: typeof data.whatsNew === 'string' ? data.whatsNew : '',
          keyFeatures: Array.isArray(data.keyFeatures)
            ? data.keyFeatures
            : [],
          permissionsInfo: Array.isArray(data.permissionsInfo)
            ? data.permissionsInfo
            : [],
          releaseNotes:
            typeof data.releaseNotes === 'string' ? data.releaseNotes : '',
          showPreviousVersions: Boolean(data.showPreviousVersions),
          status: (data.status as AppStatus) || 'draft',
          featured: Boolean(data.featured),
          releaseYear:
            typeof data.releaseYear === 'number' ? data.releaseYear : undefined,
          publishedAt: toDate(data.publishedAt),
          scheduledPublishAt: toDate(data.scheduledPublishAt),
          ownerId: String(data.ownerId || ''),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      parsedApps.sort(
        (a, b) =>
          (b.updatedAt?.getTime() || b.createdAt?.getTime() || 0) -
          (a.updatedAt?.getTime() || a.createdAt?.getTime() || 0)
      );
      setApps(parsedApps);

      const parsedCats: Category[] = catsSnap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            name: String(data.name || ''),
            slug: String(data.slug || d.id),
            iconKey: String(data.iconKey || 'grid'),
            sortOrder: Number(data.sortOrder) || 0,
            enabled: Boolean(data.enabled),
            ownerId: String(data.ownerId || ''),
            createdAt: toDate(data.createdAt),
            updatedAt: toDate(data.updatedAt),
          };
        })
        .sort((a, b) => a.sortOrder - b.sortOrder);
      setCategories(parsedCats);

      const parsedAnn: Announcement[] = annSnap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            title: String(data.title || ''),
            message: String(data.message || ''),
            priority: (data.priority as 'normal' | 'high') || 'normal',
            status: (data.status as 'published' | 'draft') || 'draft',
            expiresAt: toDate(data.expiresAt),
            ownerId: String(data.ownerId || ''),
            createdAt: toDate(data.createdAt),
            updatedAt: toDate(data.updatedAt),
          };
        })
        .sort(
          (a, b) =>
            (b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0)
        );
      setAnnouncements(parsedAnn);

      const parsedInq: Inquiry[] = inqSnap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            name: String(data.name || ''),
            email: String(data.email || ''),
            company: typeof data.company === 'string' ? data.company : '',
            subject: typeof data.subject === 'string' ? data.subject : '',
            projectType:
              typeof data.projectType === 'string' ? data.projectType : '',
            message: String(data.message || ''),
            status: (data.status as Inquiry['status']) || 'new',
            adminNote:
              typeof data.adminNote === 'string' ? data.adminNote : '',
            createdAt: toDate(data.createdAt),
            updatedAt: toDate(data.updatedAt),
          };
        })
        .sort(
          (a, b) =>
            (b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0)
        );
      setInquiries(parsedInq);

      const parsedLogs: AdminActivity[] = actSnap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            action: String(data.action || ''),
            targetType: String(data.targetType || ''),
            targetId: String(data.targetId || ''),
            summary: String(data.summary || ''),
            actorUid: String(data.actorUid || ''),
            actorEmail: String(data.actorEmail || ''),
            createdAt: toDate(data.createdAt),
          };
        })
        .sort(
          (a, b) =>
            (b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0)
        );
      setActivityLogs(parsedLogs);

      if (cfgSnap && cfgSnap.exists()) {
        const d = cfgSnap.data();
        setSiteConfig({
          ...DEFAULT_SITE_CONFIG,
          heroHeadline:
            typeof d.heroHeadline === 'string'
              ? d.heroHeadline
              : DEFAULT_SITE_CONFIG.heroHeadline,
          heroSubheadline:
            typeof d.heroSubheadline === 'string'
              ? d.heroSubheadline
              : DEFAULT_SITE_CONFIG.heroSubheadline,
          primaryCtaLabel:
            typeof d.primaryCtaLabel === 'string'
              ? d.primaryCtaLabel
              : DEFAULT_SITE_CONFIG.primaryCtaLabel,
          contactEmail:
            typeof d.contactEmail === 'string'
              ? d.contactEmail
              : DEFAULT_SITE_CONFIG.contactEmail,
          aboutVision:
            typeof d.aboutVision === 'string'
              ? d.aboutVision
              : DEFAULT_SITE_CONFIG.aboutVision,
          aboutMission:
            typeof d.aboutMission === 'string'
              ? d.aboutMission
              : DEFAULT_SITE_CONFIG.aboutMission,
          aboutPhilosophy:
            typeof d.aboutPhilosophy === 'string'
              ? d.aboutPhilosophy
              : DEFAULT_SITE_CONFIG.aboutPhilosophy,
          footerText:
            typeof d.footerText === 'string'
              ? d.footerText
              : DEFAULT_SITE_CONFIG.footerText,
          maintenanceNotice:
            typeof d.maintenanceNotice === 'string' ? d.maintenanceNotice : '',
          seoTitle:
            typeof d.seoTitle === 'string'
              ? d.seoTitle
              : DEFAULT_SITE_CONFIG.seoTitle,
          seoDescription:
            typeof d.seoDescription === 'string'
              ? d.seoDescription
              : DEFAULT_SITE_CONFIG.seoDescription,
          githubUrl: typeof d.githubUrl === 'string' ? d.githubUrl : '',
          xUrl: typeof d.xUrl === 'string' ? d.xUrl : '',
          websiteUrl: typeof d.websiteUrl === 'string' ? d.websiteUrl : '',
          privacyPolicy:
            typeof d.privacyPolicy === 'string'
              ? d.privacyPolicy
              : DEFAULT_SITE_CONFIG.privacyPolicy,
          termsOfService:
            typeof d.termsOfService === 'string'
              ? d.termsOfService
              : DEFAULT_SITE_CONFIG.termsOfService,
        });
      }

      if (statsRes && typeof statsRes === 'object') {
        setStorageStats(statsRes as StorageStats);
      }
      if (auditRes && typeof auditRes === 'object') {
        setServerAudit(auditRes as ServerAuditSnapshot);
      }
    } catch (err) {
      pushBanner(
        'error',
        err instanceof Error ? err.message : 'Unable to load console data.'
      );
    } finally {
      setLoadingData(false);
    }
  }, [user, isAdmin, serverVerified, getIdToken, pushBanner]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const metrics = useMemo(() => {
    const published = apps.filter((a) => a.status === 'published').length;
    const drafts = apps.filter((a) => a.status === 'draft').length;
    const archived = apps.filter(
      (a) => a.status === 'archived' || a.status === 'scheduled'
    ).length;
    const newInquiries = inquiries.filter((i) => i.status === 'new').length;
    return { published, drafts, archived, newInquiries };
  }, [apps, inquiries]);

  const filteredApps = useMemo(() => {
    const q = appSearch.trim().toLowerCase();
    return apps.filter((a) => {
      if (appStatusFilter !== 'all' && a.status !== appStatusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        (a.packageName || '').toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
      );
    });
  }, [apps, appSearch, appStatusFilter]);

  const openNewAppEditor = () => {
    setEditingApp(null);
    setEditorOpen(true);
  };

  const openEditAppEditor = (app: AppItem) => {
    setEditingApp(app);
    setEditorOpen(true);
  };

  const requestQuickPublish = (app: AppItem) => {
    if (
      !app.packageName ||
      !app.currentVersionName ||
      !app.currentVersionCode ||
      !app.apkStorageId ||
      !app.apkSizeBytes ||
      !app.apkSha256
    ) {
      pushBanner(
        'error',
        `Cannot publish "${app.title}" until package name, version metadata, and a verified APK binary are attached.`
      );
      openEditAppEditor(app);
      return;
    }

    const dupPkg = apps.find(
      (other) =>
        other.id !== app.id &&
        other.packageName &&
        other.packageName.toLowerCase() === app.packageName!.toLowerCase()
    );
    if (dupPkg) {
      pushBanner(
        'error',
        `Cannot publish "${app.title}": package name "${app.packageName}" conflicts with "${dupPkg.title}".`
      );
      openEditAppEditor(app);
      return;
    }

    setPublishConfirmTarget(app);
  };

  const handleQuickStatusChange = async (app: AppItem, nextStatus: AppStatus) => {
    if (!user) return;

    if (
      nextStatus === 'published' &&
      (!app.packageName ||
        !app.currentVersionName ||
        !app.currentVersionCode ||
        !app.apkStorageId ||
        !app.apkSizeBytes ||
        !app.apkSha256)
    ) {
      pushBanner(
        'error',
        `Cannot publish "${app.title}" until package name, version metadata, and a verified APK binary are attached.`
      );
      openEditAppEditor(app);
      return;
    }

    try {
      await updateDoc(doc(db, 'apps', app.id), {
        status: nextStatus,
        publishedAt:
          nextStatus === 'published'
            ? app.publishedAt || serverTimestamp()
            : app.publishedAt || null,
        updatedAt: serverTimestamp(),
      }).catch((err) =>
        handleFirestoreError(err, OperationType.UPDATE, `apps/${app.id}`)
      );

      await logAdminActivity(user, {
        action: `APP_STATUS_${nextStatus.toUpperCase()}`,
        targetType: 'app',
        targetId: app.id,
        summary: `Changed "${app.title}" status to ${nextStatus}`,
      });

      pushBanner('success', `"${app.title}" is now ${nextStatus}.`);
      await loadAdminData();
    } catch (err) {
      pushBanner(
        'error',
        err instanceof Error ? err.message : 'Unable to update application status.'
      );
    }
  };

  const handleToggleFeatured = async (app: AppItem) => {
    if (!user) return;
    try {
      await updateDoc(doc(db, 'apps', app.id), {
        featured: !app.featured,
        updatedAt: serverTimestamp(),
      }).catch((err) =>
        handleFirestoreError(err, OperationType.UPDATE, `apps/${app.id}`)
      );
      await logAdminActivity(user, {
        action: !app.featured ? 'APP_FEATURED' : 'APP_UNFEATURED',
        targetType: 'app',
        targetId: app.id,
        summary: `${!app.featured ? 'Featured' : 'Unfeatured'} "${app.title}"`,
      });
      await loadAdminData();
    } catch (err) {
      pushBanner(
        'error',
        err instanceof Error ? err.message : 'Unable to toggle featured flag.'
      );
    }
  };

  const confirmDeleteApp = async () => {
    if (!user || !deleteTarget) return;
    setDeletingApp(true);
    try {
      const target = deleteTarget;
      const verSnap = await getDocs(
        query(
          collection(db, 'app_versions'),
          where('appId', '==', target.id),
          limit(60)
        )
      ).catch(() => null);

      const apkIdsToDelete = new Set<string>();
      if (target.apkStorageId) apkIdsToDelete.add(target.apkStorageId);

      if (verSnap && verSnap.docs.length > 0) {
        const batch = writeBatch(db);
        verSnap.docs.forEach((vd) => {
          const storageId = vd.data().apkStorageId;
          if (typeof storageId === 'string' && storageId) {
            apkIdsToDelete.add(storageId);
          }
          batch.delete(vd.ref);
        });
        await batch
          .commit()
          .catch((err) =>
            handleFirestoreError(err, OperationType.DELETE, 'app_versions')
          );
      }

      await deleteDoc(doc(db, 'apps', target.id)).catch((err) =>
        handleFirestoreError(err, OperationType.DELETE, `apps/${target.id}`)
      );

      const token = await getIdToken();
      if (token) {
        for (const sid of apkIdsToDelete) {
          await fetch(apiUrl(`/api/admin/apk/${encodeURIComponent(sid)}`), {
            method: 'DELETE',
            headers: {
              Authorization: `Bearer ${token}`,
              'X-LT-Client': 'lt-apps-web',
            },
          }).catch(() => {});
        }
      }

      await logAdminActivity(user, {
        action: 'APP_DELETED',
        targetType: 'app',
        targetId: target.id,
        summary: `Deleted application "${target.title}" and associated releases`,
      });

      setDeleteTarget(null);
      pushBanner('success', `Deleted "${target.title}".`);
      await loadAdminData();
    } catch (err) {
      pushBanner(
        'error',
        err instanceof Error ? err.message : 'Unable to delete application.'
      );
    } finally {
      setDeletingApp(false);
    }
  };

  // Auth Gate 1: Session Checking
  if (!authReady || adminChecking) {
    return (
      <div className="min-h-screen bg-[#06080D] text-slate-100 flex items-center justify-center p-6">
        <div className="glass-panel rounded-2xl px-8 py-6 flex items-center gap-3 text-sm text-slate-300">
          <RefreshCw className="w-4 h-4 text-blue-400 animate-spin" />
          <span>Verifying owner session...</span>
        </div>
      </div>
    );
  }

  // Auth Gate 2: Owner Google Sign-In
  if (!user) {
    return (
      <div className="min-h-screen bg-[#06080D] text-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full glass-panel rounded-2xl p-8 space-y-6">
          <div className="flex items-center justify-between">
            <span className="font-display text-lg font-bold text-white">
              LT APPS
            </span>
            <Lock className="w-5 h-5 text-blue-400" />
          </div>

          <div className="space-y-2">
            <h1 className="font-display text-2xl font-bold text-white">
              Owner Publishing Console
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Sign in with the authorized LT APPS Google account to publish Android apps, upload verified APK binaries, and manage site content.
            </p>
          </div>

          {authError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-950/60 border border-red-500/30 text-red-200 text-xs sm:text-sm"
            >
              {authError}
            </div>
          )}

          <div className="space-y-3">
            <button
              type="button"
              onClick={signInWithGoogle}
              className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-3 text-sm font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-500 transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              Continue with Google
            </button>
            <button
              type="button"
              onClick={onBackToSite}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-medium text-slate-300 glass-panel rounded-xl hover:bg-white/10 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Return to Public Website
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Auth Gate 3: Unauthorized Account
  if (!isAdmin || !serverVerified) {
    return (
      <div className="min-h-screen bg-[#06080D] text-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full glass-panel rounded-2xl p-8 space-y-6">
          <div className="flex items-center gap-2.5 text-red-300">
            <ShieldAlert className="w-6 h-6 shrink-0" />
            <h1 className="font-display text-xl font-bold text-white">
              Owner Access Restricted
            </h1>
          </div>
          <p className="text-sm text-slate-300 leading-relaxed">
            Signed in as <span className="font-mono text-white">{user.email}</span>. This console is restricted exclusively to the verified LT APPS studio owner. Public publishing and account elevation are disabled.
          </p>
          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={signOutUser}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-red-600/80 rounded-xl hover:bg-red-600 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
            <button
              type="button"
              onClick={onBackToSite}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-200 glass-panel rounded-xl hover:bg-white/10 cursor-pointer"
            >
              Back to Website
            </button>
          </div>
        </div>
      </div>
    );
  }

  const navItems: {
    id: AdminTab;
    label: string;
    icon: typeof LayoutDashboard;
    count?: number;
  }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'apps', label: 'Applications', icon: Package, count: apps.length },
    { id: 'versions', label: 'Versions & APKs', icon: History },
    {
      id: 'categories',
      label: 'Categories',
      icon: FolderKanban,
      count: categories.length,
    },
    {
      id: 'announcements',
      label: 'Announcements',
      icon: Megaphone,
      count: announcements.length,
    },
    {
      id: 'inquiries',
      label: 'Inquiries',
      icon: Inbox,
      count: metrics.newInquiries || undefined,
    },
    { id: 'cms', label: 'Website CMS', icon: Globe },
    { id: 'activity', label: 'Activity Logs', icon: Activity },
    { id: 'security', label: 'Security & Backups', icon: ShieldCheck },
  ];

  const selectTab = (tab: AdminTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#06080D] text-slate-100 flex flex-col lg:flex-row">
      {/* Mobile Header */}
      <header className="lg:hidden sticky top-0 z-30 bg-[#06080D]/90 backdrop-blur-xl border-b border-white/[0.08] px-4 h-14 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Toggle admin menu"
            className="p-2 rounded-lg border border-white/10 text-slate-200 cursor-pointer"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
          <span className="font-display text-base font-bold text-white">
            LT APPS Console
          </span>
        </div>
        <button
          type="button"
          onClick={openNewAppEditor}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-lg cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          New App
        </button>
      </header>

      {/* Sidebar */}
      <aside
        className={`${
          mobileMenuOpen ? 'fixed inset-0 top-14 z-30 bg-[#06080D]/95 backdrop-blur-xl flex' : 'hidden'
        } lg:flex lg:static lg:w-64 lg:shrink-0 flex-col border-r border-white/[0.08] bg-[#080B13]`}
      >
        <div className="hidden lg:block px-5 py-5 border-b border-white/[0.08]">
          <div className="font-display text-lg font-bold tracking-tight text-white">
            LT APPS
          </div>
          <div className="text-xs text-blue-400 mt-0.5">Owner Console</div>
        </div>

        <div className="p-4 border-b border-white/[0.07]">
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              openNewAppEditor();
            }}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-500 transition-colors cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            Publish New App
          </button>
        </div>

        <nav
          aria-label="Admin Navigation"
          className="flex-1 overflow-y-auto p-3 space-y-1"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={`w-full px-3.5 py-2.5 rounded-xl text-left text-sm font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  active
                    ? 'bg-white/10 text-white'
                    : 'text-slate-400 hover:text-white hover:bg-white/[0.04]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.count === 'number' && (
                  <span className="font-mono text-xs text-slate-400 tabular-nums">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/[0.08] space-y-2 text-xs">
          <div className="px-2 py-1 text-slate-400 truncate font-mono">
            {user.email}
          </div>
          <button
            type="button"
            onClick={onBackToSite}
            className="w-full px-3 py-2 rounded-xl text-left text-slate-200 hover:bg-white/[0.06] flex items-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            View Public Website
          </button>
          <button
            type="button"
            onClick={signOutUser}
            className="w-full px-3 py-2 rounded-xl text-left text-red-300 hover:bg-red-500/10 flex items-center gap-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-white capitalize">
              {navItems.find((n) => n.id === activeTab)?.label || 'Overview'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              Owner-only Android app publishing, APK integrity, and platform CMS
            </p>
          </div>
          <button
            type="button"
            disabled={loadingData}
            onClick={loadAdminData}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 glass-panel rounded-xl hover:bg-white/10 self-start sm:self-auto cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {banner && (
          <div
            role="status"
            className={`px-4 py-3 rounded-xl border text-xs sm:text-sm flex items-center justify-between gap-3 ${
              banner.type === 'success'
                ? 'bg-emerald-950/60 border-emerald-500/35 text-emerald-200'
                : 'bg-red-950/60 border-red-500/35 text-red-200'
            }`}
          >
            <span>{banner.text}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="text-slate-300 hover:text-white cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* 1. Overview */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
              <div className="glass-panel rounded-2xl p-5">
                <div className="text-xs text-slate-400">Published Apps</div>
                <div className="mt-2 font-mono text-2xl font-bold text-white tabular-nums">
                  {metrics.published}
                </div>
              </div>
              <div className="glass-panel rounded-2xl p-5">
                <div className="text-xs text-slate-400">Drafts</div>
                <div className="mt-2 font-mono text-2xl font-bold text-amber-300 tabular-nums">
                  {metrics.drafts}
                </div>
              </div>
              <div className="glass-panel rounded-2xl p-5">
                <div className="text-xs text-slate-400">Archived / Scheduled</div>
                <div className="mt-2 font-mono text-2xl font-bold text-slate-300 tabular-nums">
                  {metrics.archived}
                </div>
              </div>
              <div className="glass-panel rounded-2xl p-5">
                <div className="text-xs text-slate-400">Verified Downloads</div>
                <div className="mt-2 font-mono text-2xl font-bold text-blue-400 tabular-nums">
                  {storageStats ? storageStats.totalVerifiedDownloads : 0}
                </div>
              </div>
              <div className="glass-panel rounded-2xl p-5 col-span-2 lg:col-span-1">
                <div className="text-xs text-slate-400">Storage Used</div>
                <div className="mt-2 font-mono text-lg font-bold text-white tabular-nums">
                  {storageStats
                    ? formatBytes(
                        storageStats.totalApkBytes + storageStats.totalMediaBytes
                      )
                    : '—'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 glass-panel rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
                  <h2 className="font-display text-sm font-semibold text-white">
                    Recently Updated Applications
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('apps')}
                    className="text-xs text-blue-400 hover:underline cursor-pointer"
                  >
                    Manage all →
                  </button>
                </div>
                {apps.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-400">
                    No applications created yet. Click &ldquo;Publish New App&rdquo; to upload your first Android release.
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.07]">
                    {apps.slice(0, 5).map((app) => (
                      <div
                        key={app.id}
                        className="px-5 py-3.5 flex items-center justify-between gap-4"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-slate-900 border border-white/10 overflow-hidden shrink-0 flex items-center justify-center">
                            {app.iconUrl ? (
                              <StudioMedia
                                src={app.iconUrl}
                                alt={app.title}
                                className="w-full h-full object-contain p-1"
                              />
                            ) : (
                              <Smartphone className="w-4 h-4 text-blue-400" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-white truncate">
                              {app.title}
                            </div>
                            <div className="text-xs text-slate-400 font-mono truncate">
                              {app.currentVersionName
                                ? `v${app.currentVersionName}`
                                : 'No version'}{' '}
                              · {formatBytes(app.apkSizeBytes)}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <StatusLabel status={app.status} />
                          <button
                            type="button"
                            onClick={() => openEditAppEditor(app)}
                            className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
                            aria-label={`Edit ${app.title}`}
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 glass-panel rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
                  <h2 className="font-display text-sm font-semibold text-white">
                    Recent Activity
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('activity')}
                    className="text-xs text-blue-400 hover:underline cursor-pointer"
                  >
                    Full log →
                  </button>
                </div>
                {activityLogs.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-400">
                    No owner events logged yet.
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.07]">
                    {activityLogs.slice(0, 6).map((log) => (
                      <div key={log.id} className="px-5 py-3 space-y-0.5">
                        <div className="text-xs sm:text-sm text-slate-200">
                          {log.summary}
                        </div>
                        <div className="text-xs text-slate-500 font-mono">
                          {formatDateTime(log.createdAt)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* 2. Applications List */}
        {activeTab === 'apps' && (
          <div className="space-y-4">
            <div className="glass-panel rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={appSearch}
                  onChange={(e) => setAppSearch(e.target.value)}
                  placeholder="Filter by name, package, or category..."
                  className="w-full pl-10 pr-4 py-2 text-sm glass-input rounded-xl"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 bg-white/[0.04] border border-white/10 rounded-xl overflow-x-auto">
                  {(
                    ['all', 'published', 'draft', 'scheduled', 'archived'] as const
                  ).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setAppStatusFilter(st)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg capitalize whitespace-nowrap cursor-pointer ${
                        appStatusFilter === st
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={openNewAppEditor}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-500 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add Application
                </button>
              </div>
            </div>

            <div className="glass-panel rounded-2xl overflow-hidden">
              {filteredApps.length === 0 ? (
                <div className="p-12 text-center text-sm text-slate-400">
                  {apps.length === 0
                    ? 'No applications yet. Use "Add Application" to publish your first Android app.'
                    : 'No applications match your current filter.'}
                </div>
              ) : (
                <div className="divide-y divide-white/[0.07]">
                  {filteredApps.map((app) => {
                    const dlCount = storageStats?.countsByApp[app.id] || 0;
                    return (
                      <div
                        key={app.id}
                        className="p-4 sm:px-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-white/[0.02]"
                      >
                        <div className="flex items-start gap-4 min-w-0">
                          <div className="w-12 h-12 rounded-xl bg-slate-900 border border-white/10 overflow-hidden shrink-0 flex items-center justify-center">
                            {app.iconUrl ? (
                              <StudioMedia
                                src={app.iconUrl}
                                alt={app.title}
                                className="w-full h-full object-contain p-1"
                              />
                            ) : (
                              <Smartphone className="w-5 h-5 text-blue-400" />
                            )}
                          </div>
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2.5">
                              <span className="font-display text-base font-semibold text-white">
                                {app.title}
                              </span>
                              <StatusLabel status={app.status} />
                              {app.featured && (
                                <span className="text-xs font-medium text-amber-300">
                                  · Featured
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-400 font-mono truncate">
                              {app.category} ·{' '}
                              {app.packageName || 'package unset'} ·{' '}
                              {app.currentVersionName
                                ? `v${app.currentVersionName}`
                                : 'no version'}{' '}
                              · {formatBytes(app.apkSizeBytes)} ·{' '}
                              <span className="inline-flex items-center gap-1">
                                <Download className="w-3 h-3" />
                                {dlCount}
                              </span>{' '}
                              · Updated {formatShortDate(app.updatedAt)}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleFeatured(app)}
                            aria-label={
                              app.featured
                                ? `Unfeature ${app.title}`
                                : `Feature ${app.title}`
                            }
                            className={`p-2 rounded-lg border text-xs cursor-pointer ${
                              app.featured
                                ? 'border-amber-500/40 text-amber-300 bg-amber-500/10'
                                : 'border-white/10 text-slate-400 hover:text-white'
                            }`}
                          >
                            <Star className="w-4 h-4" />
                          </button>

                          {app.status !== 'published' ? (
                            <button
                              type="button"
                              onClick={() => requestQuickPublish(app)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-emerald-200 bg-emerald-500/15 border border-emerald-500/30 rounded-lg hover:bg-emerald-500/25 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Publish
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                handleQuickStatusChange(app, 'draft')
                              }
                              className="px-3 py-1.5 text-xs font-medium text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded-lg hover:bg-amber-500/20 cursor-pointer"
                            >
                              Unpublish
                            </button>
                          )}

                          {app.status !== 'archived' && (
                            <button
                              type="button"
                              onClick={() =>
                                handleQuickStatusChange(app, 'archived')
                              }
                              aria-label={`Archive ${app.title}`}
                              className="p-2 text-slate-400 hover:text-white rounded-lg border border-white/10 cursor-pointer"
                            >
                              <Archive className="w-4 h-4" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => openEditAppEditor(app)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.06] border border-white/10 rounded-lg hover:bg-white/10 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Edit
                          </button>

                          <button
                            type="button"
                            onClick={() => setDeleteTarget(app)}
                            aria-label={`Delete ${app.title}`}
                            className="p-2 text-slate-400 hover:text-red-300 rounded-lg border border-white/10 hover:border-red-500/30 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 3. Versions & APKs */}
        {activeTab === 'versions' && (
          <VersionsManager
            apps={apps}
            onRefreshParent={loadAdminData}
            onBanner={pushBanner}
          />
        )}

        {/* 4. Categories */}
        {activeTab === 'categories' && (
          <CategoriesManager
            categories={categories}
            onRefresh={loadAdminData}
            onBanner={pushBanner}
          />
        )}

        {/* 5. Announcements */}
        {activeTab === 'announcements' && (
          <AnnouncementsManager
            announcements={announcements}
            onRefresh={loadAdminData}
            onBanner={pushBanner}
          />
        )}

        {/* 6. Inquiries */}
        {activeTab === 'inquiries' && (
          <InquiriesManager
            inquiries={inquiries}
            onRefresh={loadAdminData}
            onBanner={pushBanner}
          />
        )}

        {/* 7. Website CMS */}
        {activeTab === 'cms' && (
          <CmsSettingsManager
            initialConfig={siteConfig}
            onRefresh={loadAdminData}
            onBanner={pushBanner}
          />
        )}

        {/* 8. Activity Logs */}
        {activeTab === 'activity' && (
          <ActivityLogsView logs={activityLogs} serverAudit={serverAudit} />
        )}

        {/* 9. Security & Backups */}
        {activeTab === 'security' && (
          <SecurityBackupsView
            apps={apps}
            categories={categories}
            announcements={announcements}
            siteConfig={siteConfig}
            storageStats={storageStats}
            onRefresh={loadAdminData}
            onBanner={pushBanner}
          />
        )}
      </main>

      {/* App Editor Modal */}
      {editorOpen && (
        <AppEditorModal
          editingApp={editingApp}
          existingApps={apps}
          categories={categories}
          onClose={() => {
            setEditorOpen(false);
            setEditingApp(null);
          }}
          onSaved={async (msg) => {
            setEditorOpen(false);
            setEditingApp(null);
            pushBanner('success', msg);
            await loadAdminData();
          }}
        />
      )}

      {/* Explicit Owner Publish Confirmation Modal */}
      {publishConfirmTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => !publishingConfirm && setPublishConfirmTarget(null)}
        >
          <div
            className="max-w-md w-full bg-[#0B0F19] border border-white/15 rounded-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 text-emerald-300">
              <ShieldCheck className="w-5 h-5" />
              <h2 className="font-display text-lg font-bold text-white">
                Confirm Public Release
              </h2>
            </div>
            <p className="text-sm text-slate-300 leading-relaxed">
              Publishing <strong className="text-white">{publishConfirmTarget.title}</strong> makes its storefront listing and APK download publicly accessible. Verify release details below:
            </p>
            <div className="p-3.5 rounded-xl bg-black/40 border border-white/10 space-y-1.5 text-xs font-mono text-slate-300">
              <div>Package: {publishConfirmTarget.packageName}</div>
              <div>
                Version: v{publishConfirmTarget.currentVersionName} (code{' '}
                {publishConfirmTarget.currentVersionCode})
              </div>
              <div className="break-all">
                SHA-256: {publishConfirmTarget.apkSha256}
              </div>
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={publishingConfirm}
                onClick={() => setPublishConfirmTarget(null)}
                className="px-4 py-2 text-xs sm:text-sm font-medium text-slate-300 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={publishingConfirm}
                onClick={async () => {
                  const target = publishConfirmTarget;
                  setPublishingConfirm(true);
                  try {
                    await handleQuickStatusChange(target, 'published');
                  } finally {
                    setPublishingConfirm(false);
                    setPublishConfirmTarget(null);
                  }
                }}
                className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-emerald-600 rounded-xl hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
              >
                {publishingConfirm ? 'Publishing...' : 'Confirm & Publish'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => !deletingApp && setDeleteTarget(null)}
        >
          <div
            className="max-w-md w-full bg-[#0B0F19] border border-white/15 rounded-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-display text-lg font-bold text-white">
              Delete {deleteTarget.title}?
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              This will permanently remove the application listing, its version history records, and attached APK binaries from server storage. This action cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={deletingApp}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs sm:text-sm font-medium text-slate-300 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingApp}
                onClick={confirmDeleteApp}
                className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-red-600 rounded-xl hover:bg-red-500 disabled:opacity-50 cursor-pointer"
              >
                {deletingApp ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
