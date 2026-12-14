import { useCallback, useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  Timestamp,
  where,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { apiUrl } from '../lib/api';
import {
  Announcement,
  AppImageKey,
  AppItem,
  Category,
  DEFAULT_SITE_CONFIG,
  SiteConfig,
} from '../types/models';

function toDate(val: unknown): Date | null {
  if (val instanceof Timestamp) return val.toDate();
  if (val instanceof Date) return val;
  return null;
}

export interface PublicCatalogState {
  loading: boolean;
  error: string | null;
  apps: AppItem[];
  categories: Category[];
  announcements: Announcement[];
  siteConfig: SiteConfig;
  downloadCounts: Record<string, number>;
  totalVerifiedDownloads: number;
  refresh: () => Promise<void>;
}

export function usePublicCatalog(): PublicCatalogState {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [apps, setApps] = useState<AppItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [siteConfig, setSiteConfig] = useState<SiteConfig>(DEFAULT_SITE_CONFIG);
  const [downloadCounts, setDownloadCounts] = useState<Record<string, number>>({});
  const [totalVerifiedDownloads, setTotalVerifiedDownloads] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [configSnap, appsSnap, catsSnap, annSnap, dlRes] = await Promise.all([
        getDoc(doc(db, 'site_config', 'public')).catch(() => null),
        getDocs(
          query(
            collection(db, 'apps'),
            where('status', '==', 'published'),
            limit(60)
          )
        ).catch(() => null),
        getDocs(
          query(
            collection(db, 'categories'),
            where('enabled', '==', true),
            limit(40)
          )
        ).catch(() => null),
        getDocs(
          query(
            collection(db, 'announcements'),
            where('status', '==', 'published'),
            limit(10)
          )
        ).catch(() => null),
        fetch(apiUrl('/api/public/download-counts'))
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);

      if (configSnap && configSnap.exists()) {
        const d = configSnap.data();
        setSiteConfig({
          heroHeadline:
            typeof d.heroHeadline === 'string' && d.heroHeadline.trim()
              ? d.heroHeadline
              : DEFAULT_SITE_CONFIG.heroHeadline,
          heroSubheadline:
            typeof d.heroSubheadline === 'string' && d.heroSubheadline.trim()
              ? d.heroSubheadline
              : DEFAULT_SITE_CONFIG.heroSubheadline,
          primaryCtaLabel:
            typeof d.primaryCtaLabel === 'string' && d.primaryCtaLabel.trim()
              ? d.primaryCtaLabel
              : DEFAULT_SITE_CONFIG.primaryCtaLabel,
          contactEmail:
            typeof d.contactEmail === 'string' && d.contactEmail.trim()
              ? d.contactEmail
              : DEFAULT_SITE_CONFIG.contactEmail,
          aboutVision:
            typeof d.aboutVision === 'string' && d.aboutVision.trim()
              ? d.aboutVision
              : DEFAULT_SITE_CONFIG.aboutVision,
          aboutMission:
            typeof d.aboutMission === 'string' && d.aboutMission.trim()
              ? d.aboutMission
              : DEFAULT_SITE_CONFIG.aboutMission,
          aboutPhilosophy:
            typeof d.aboutPhilosophy === 'string' && d.aboutPhilosophy.trim()
              ? d.aboutPhilosophy
              : DEFAULT_SITE_CONFIG.aboutPhilosophy,
          footerText:
            typeof d.footerText === 'string' && d.footerText.trim()
              ? d.footerText
              : DEFAULT_SITE_CONFIG.footerText,
          maintenanceNotice:
            typeof d.maintenanceNotice === 'string' ? d.maintenanceNotice : '',
          seoTitle:
            typeof d.seoTitle === 'string' && d.seoTitle.trim()
              ? d.seoTitle
              : DEFAULT_SITE_CONFIG.seoTitle,
          seoDescription:
            typeof d.seoDescription === 'string' && d.seoDescription.trim()
              ? d.seoDescription
              : DEFAULT_SITE_CONFIG.seoDescription,
          githubUrl: typeof d.githubUrl === 'string' ? d.githubUrl : '',
          xUrl: typeof d.xUrl === 'string' ? d.xUrl : '',
          websiteUrl: typeof d.websiteUrl === 'string' ? d.websiteUrl : '',
          privacyPolicy:
            typeof d.privacyPolicy === 'string' && d.privacyPolicy.trim()
              ? d.privacyPolicy
              : DEFAULT_SITE_CONFIG.privacyPolicy,
          termsOfService:
            typeof d.termsOfService === 'string' && d.termsOfService.trim()
              ? d.termsOfService
              : DEFAULT_SITE_CONFIG.termsOfService,
        });
      }

      if (appsSnap) {
        const parsedApps: AppItem[] = appsSnap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            title: String(d.title || ''),
            slug: String(d.slug || docSnap.id),
            packageName: typeof d.packageName === 'string' ? d.packageName : '',
            category: String(d.category || 'Utilities'),
            categoryId: typeof d.categoryId === 'string' ? d.categoryId : '',
            shortDescription:
              typeof d.shortDescription === 'string'
                ? d.shortDescription
                : typeof d.summary === 'string'
                ? d.summary
                : '',
            fullDescription:
              typeof d.fullDescription === 'string'
                ? d.fullDescription
                : typeof d.summary === 'string'
                ? d.summary
                : '',
            summary: typeof d.summary === 'string' ? d.summary : '',
            clientOutcome:
              typeof d.clientOutcome === 'string' ? d.clientOutcome : '',
            liveUrl: typeof d.liveUrl === 'string' ? d.liveUrl : '',
            imageKey: (d.imageKey as AppImageKey) || 'obsidian',
            iconUrl: typeof d.iconUrl === 'string' ? d.iconUrl : '',
            coverUrl: typeof d.coverUrl === 'string' ? d.coverUrl : '',
            screenshots: Array.isArray(d.screenshots) ? d.screenshots : [],
            screenshotAlts: Array.isArray(d.screenshotAlts)
              ? d.screenshotAlts
              : [],
            currentVersionName:
              typeof d.currentVersionName === 'string'
                ? d.currentVersionName
                : '',
            currentVersionCode:
              typeof d.currentVersionCode === 'number'
                ? d.currentVersionCode
                : undefined,
            activeVersionId:
              typeof d.activeVersionId === 'string' ? d.activeVersionId : '',
            apkStorageId:
              typeof d.apkStorageId === 'string' ? d.apkStorageId : '',
            apkFileName:
              typeof d.apkFileName === 'string' ? d.apkFileName : '',
            apkSizeBytes:
              typeof d.apkSizeBytes === 'number' ? d.apkSizeBytes : undefined,
            apkSha256: typeof d.apkSha256 === 'string' ? d.apkSha256 : '',
            apkVerifiedZip: Boolean(d.apkVerifiedZip),
            minAndroidVersion:
              typeof d.minAndroidVersion === 'string'
                ? d.minAndroidVersion
                : '',
            targetAndroidVersion:
              typeof d.targetAndroidVersion === 'string'
                ? d.targetAndroidVersion
                : '',
            whatsNew: typeof d.whatsNew === 'string' ? d.whatsNew : '',
            keyFeatures: Array.isArray(d.keyFeatures) ? d.keyFeatures : [],
            permissionsInfo: Array.isArray(d.permissionsInfo)
              ? d.permissionsInfo
              : [],
            releaseNotes:
              typeof d.releaseNotes === 'string' ? d.releaseNotes : '',
            showPreviousVersions: Boolean(d.showPreviousVersions),
            status: 'published',
            featured: Boolean(d.featured),
            releaseYear:
              typeof d.releaseYear === 'number' ? d.releaseYear : undefined,
            publishedAt: toDate(d.publishedAt),
            ownerId: String(d.ownerId || ''),
            createdAt: toDate(d.createdAt),
            updatedAt: toDate(d.updatedAt),
          };
        });
        setApps(parsedApps);
      }

      if (catsSnap) {
        const parsedCats: Category[] = catsSnap.docs
          .map((docSnap) => {
            const d = docSnap.data();
            return {
              id: docSnap.id,
              name: String(d.name || ''),
              slug: String(d.slug || docSnap.id),
              iconKey: String(d.iconKey || 'grid'),
              sortOrder: Number(d.sortOrder) || 0,
              enabled: Boolean(d.enabled),
              ownerId: String(d.ownerId || ''),
              createdAt: toDate(d.createdAt),
              updatedAt: toDate(d.updatedAt),
            };
          })
          .sort((a, b) => a.sortOrder - b.sortOrder);
        setCategories(parsedCats);
      }

      if (annSnap) {
        const now = Date.now();
        const parsedAnn: Announcement[] = annSnap.docs
          .map((docSnap) => {
            const d = docSnap.data();
            return {
              id: docSnap.id,
              title: String(d.title || ''),
              message: String(d.message || ''),
              priority: (d.priority as 'normal' | 'high') || 'normal',
              status: 'published' as const,
              expiresAt: toDate(d.expiresAt),
              ownerId: String(d.ownerId || ''),
              createdAt: toDate(d.createdAt),
              updatedAt: toDate(d.updatedAt),
            };
          })
          .filter((a) => !a.expiresAt || a.expiresAt.getTime() > now);
        setAnnouncements(parsedAnn);
      }

      if (dlRes && typeof dlRes === 'object') {
        setDownloadCounts(dlRes.countsByApp || {});
        setTotalVerifiedDownloads(Number(dlRes.totalVerifiedDownloads) || 0);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load catalog data.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return {
    loading,
    error,
    apps,
    categories,
    announcements,
    siteConfig,
    downloadCounts,
    totalVerifiedDownloads,
    refresh: load,
  };
}
