export type AppStatus = 'published' | 'draft' | 'archived' | 'scheduled';
export type VersionStatus = 'draft' | 'active' | 'archived' | 'disabled';
export type AppImageKey =
  | 'obsidian'
  | 'preview_one'
  | 'preview_two'
  | 'studio'
  | 'analytics'
  | 'commerce'
  | 'workflow';

export type InquiryStatus = 'new' | 'reviewed' | 'archived';

export interface AppItem {
  id: string;
  title: string;
  slug: string;
  packageName?: string;
  category: string;
  categoryId?: string;
  shortDescription?: string;
  fullDescription?: string;
  summary?: string;
  clientOutcome?: string;
  liveUrl?: string;
  imageKey?: AppImageKey;
  iconUrl?: string;
  coverUrl?: string;
  screenshots?: string[];
  screenshotAlts?: string[];
  currentVersionName?: string;
  currentVersionCode?: number;
  activeVersionId?: string;
  apkStorageId?: string;
  apkFileName?: string;
  apkSizeBytes?: number;
  apkSha256?: string;
  apkVerifiedZip?: boolean;
  minAndroidVersion?: string;
  targetAndroidVersion?: string;
  whatsNew?: string;
  keyFeatures?: string[];
  permissionsInfo?: string[];
  releaseNotes?: string;
  showPreviousVersions?: boolean;
  status: AppStatus;
  featured: boolean;
  releaseYear?: number;
  publishedAt?: Date | null;
  scheduledPublishAt?: Date | null;
  ownerId: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface AppVersion {
  id: string;
  appId: string;
  versionName: string;
  versionCode: number;
  minAndroidVersion?: string;
  targetAndroidVersion?: string;
  releaseNotes?: string;
  whatsNew?: string;
  apkStorageId: string;
  apkFileName: string;
  apkSizeBytes: number;
  apkSha256: string;
  apkVerifiedZip: boolean;
  status: VersionStatus;
  ownerId: string;
  publishedAt?: Date | null;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  iconKey: string;
  sortOrder: number;
  enabled: boolean;
  ownerId: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface Announcement {
  id: string;
  title: string;
  message: string;
  priority: 'normal' | 'high';
  status: 'published' | 'draft';
  expiresAt?: Date | null;
  ownerId: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface AdminActivity {
  id: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  actorUid: string;
  actorEmail: string;
  createdAt?: Date | null;
}

export interface Inquiry {
  id: string;
  name: string;
  email: string;
  company?: string;
  subject?: string;
  projectType?: string;
  message: string;
  status: InquiryStatus;
  adminNote?: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface SiteConfig {
  heroHeadline: string;
  heroSubheadline: string;
  primaryCtaLabel: string;
  contactEmail: string;
  aboutVision?: string;
  aboutMission?: string;
  aboutPhilosophy?: string;
  footerText?: string;
  maintenanceNotice?: string;
  seoTitle?: string;
  seoDescription?: string;
  githubUrl?: string;
  xUrl?: string;
  websiteUrl?: string;
  privacyPolicy?: string;
  termsOfService?: string;
  updatedBy?: string;
  updatedAt?: Date | null;
}

export interface StorageStats {
  apkFileCount: number;
  mediaFileCount: number;
  totalApkBytes: number;
  totalMediaBytes: number;
  totalVerifiedDownloads: number;
  countsByApp: Record<string, number>;
  countsByVersion: Record<string, number>;
}

export const IMAGE_MAP: Record<AppImageKey, string> = {
  obsidian: '/src/assets/images/lt_hero_obsidian_1797236449715.jpg',
  preview_one: '/src/assets/images/lt_app_preview_one_1797236450810.jpg',
  preview_two: '/src/assets/images/lt_app_preview_two_1797236451241.jpg',
  studio: '/src/assets/images/lt_studio_about_1797236451206.jpg',
  analytics: '/src/assets/images/app_showcase_analytics_1797235205543.jpg',
  commerce: '/src/assets/images/app_showcase_commerce_1797235204756.jpg',
  workflow: '/src/assets/images/app_showcase_workflow_1797235207405.jpg',
};

export const APP_IMAGE_KEYS: { key: AppImageKey; label: string }[] = [
  { key: 'obsidian', label: 'Obsidian Hardware' },
  { key: 'preview_one', label: 'Basalt Android Device' },
  { key: 'preview_two', label: 'Smoked Glass Layers' },
  { key: 'studio', label: 'Night Engineering Studio' },
];

export const DEFAULT_CATEGORY_SUGGESTIONS = [
  { name: 'AI & Assistant', iconKey: 'cpu' },
  { name: 'Productivity', iconKey: 'layers' },
  { name: 'Utilities', iconKey: 'wrench' },
  { name: 'Communication', iconKey: 'message' },
  { name: 'Education', iconKey: 'book' },
  { name: 'Entertainment', iconKey: 'film' },
  { name: 'Tools', iconKey: 'terminal' },
  { name: 'Lifestyle', iconKey: 'compass' },
  { name: 'Games', iconKey: 'gamepad' },
  { name: 'Other', iconKey: 'grid' },
];

export const VALIDATION_LIMITS = {
  app: {
    titleMin: 2,
    titleMax: 100,
    slugMin: 2,
    slugMax: 80,
    packageMax: 150,
    shortMax: 200,
    fullMax: 4000,
    whatsNewMax: 2000,
    releaseNotesMax: 2000,
  },
  inquiry: {
    nameMin: 2,
    nameMax: 100,
    emailMax: 160,
    subjectMin: 2,
    subjectMax: 160,
    messageMin: 10,
    messageMax: 2000,
    adminNoteMax: 500,
  },
  siteConfig: {
    headlineMin: 6,
    headlineMax: 140,
    subheadlineMin: 12,
    subheadlineMax: 360,
    ctaMin: 2,
    ctaMax: 40,
    emailMax: 160,
  },
} as const;

export const SLUG_REGEX = /^[a-z0-9-]+$/;
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PACKAGE_REGEX = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/;
export const URL_REGEX = /^https?:\/\/.+$/;
export const BOOTSTRAPPED_ADMIN_EMAIL = 'sdtapu95@gmail.com';

export const DEFAULT_SITE_CONFIG: SiteConfig = {
  heroHeadline: 'Discover the Next Generation of Apps.',
  heroSubheadline:
    'LT APPS is an independent Android application studio and official distribution platform—engineered for speed, privacy, and direct verified releases.',
  primaryCtaLabel: 'Explore Apps',
  contactEmail: 'hello@ltapps.io',
  aboutVision:
    'Build focused, resilient Android software that respects user attention, device battery, and personal privacy without unnecessary bloat.',
  aboutMission:
    'Publish every LT APPS release directly from our studio with transparent version histories, explicit permission summaries, and verified SHA-256 package integrity.',
  aboutPhilosophy:
    'Every application starts with clear utility, disciplined dark-mode craft, and fast native performance tuned for both flagship hardware and everyday Android phones.',
  footerText: 'Independent Android Application Studio & Official Publishing Platform.',
  maintenanceNotice: '',
  seoTitle: 'LT APPS — Your Apps. Your Ecosystem.',
  seoDescription:
    'Discover and download official Android applications published directly by LT APPS.',
  privacyPolicy:
    'LT APPS collects only the information you explicitly provide when submitting a contact inquiry (name, email address, subject, and message). We do not sell personal data or embed third-party ad networks on this platform. APK downloads record anonymized aggregate counts without tracking personal device identifiers.',
  termsOfService:
    'Applications published on LT APPS are official releases distributed by LT APPS for personal and authorized use. By downloading an APK package, you agree to verify the displayed SHA-256 checksum when sideloading and refrain from redistributing modified binaries under the LT APPS name.',
};

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, VALIDATION_LIMITS.app.slugMax);
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

export function createDocId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9-]/g, '')
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rand}`.slice(0, 120);
}
