import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileJson,
  HardDrive,
  LogOut,
  Plus,
  Server,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { apiUrl } from '../../lib/api';
import { logAdminActivity } from '../../lib/activityLog';
import { useAuth } from '../../context/AuthContext';
import {
  AdminActivity,
  Announcement,
  AppItem,
  Category,
  createDocId,
  DEFAULT_CATEGORY_SUGGESTIONS,
  DEFAULT_SITE_CONFIG,
  EMAIL_REGEX,
  formatBytes,
  Inquiry,
  InquiryStatus,
  SiteConfig,
  slugify,
  StorageStats,
  VALIDATION_LIMITS,
} from '../../types/models';
import { formatDateTime, formatShortDate, StatusLabel } from './AdminHelpers';

/* ============================================================================
 * Categories Manager
 * ========================================================================= */
export function CategoriesManager({
  categories,
  onRefresh,
  onBanner,
}: {
  categories: Category[];
  onRefresh: () => Promise<void>;
  onBanner: (t: 'success' | 'error', msg: string) => void;
}) {
  const { user } = useAuth();
  const [name, setName] = useState('');
  const [iconKey, setIconKey] = useState('grid');
  const [sortOrder, setSortOrder] = useState(categories.length + 1);
  const [saving, setSaving] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !name.trim()) return;
    setSaving(true);
    try {
      const id = createDocId('cat');
      const slug = slugify(name.trim()) || 'category';
      await setDoc(doc(db, 'categories', id), {
        name: name.trim(),
        slug,
        iconKey: iconKey.trim() || 'grid',
        sortOrder: Number(sortOrder) || 0,
        enabled: true,
        ownerId: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch((err) =>
        handleFirestoreError(err, OperationType.CREATE, `categories/${id}`)
      );
      await logAdminActivity(user, {
        action: 'CATEGORY_CREATED',
        targetType: 'category',
        targetId: id,
        summary: `Created category "${name.trim()}"`,
      });
      setName('');
      onBanner('success', `Added category "${name.trim()}".`);
      await onRefresh();
    } catch (err) {
      onBanner(
        'error',
        err instanceof Error ? err.message : 'Unable to add category.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSeedDefaults = async () => {
    if (!user || categories.length > 0) return;
    setSaving(true);
    try {
      const batch = writeBatch(db);
      DEFAULT_CATEGORY_SUGGESTIONS.forEach((c, idx) => {
        const id = `cat-${slugify(c.name)}`;
        batch.set(doc(db, 'categories', id), {
          name: c.name,
          slug: slugify(c.name),
          iconKey: c.iconKey,
          sortOrder: idx + 1,
          enabled: true,
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      await batch
        .commit()
        .catch((err) =>
          handleFirestoreError(err, OperationType.WRITE, 'categories')
        );
      await logAdminActivity(user, {
        action: 'CATEGORIES_INITIALIZED',
        targetType: 'category',
        targetId: 'batch',
        summary: 'Initialized default Android app categories',
      });
      onBanner('success', 'Initialized starter categories.');
      await onRefresh();
    } catch (err) {
      onBanner(
        'error',
        err instanceof Error ? err.message : 'Unable to initialize categories.'
      );
    } finally {
      setSaving(false);
    }
  };

  const toggleEnabled = async (cat: Category) => {
    if (!user) return;
    try {
      await updateDoc(doc(db, 'categories', cat.id), {
        enabled: !cat.enabled,
        updatedAt: serverTimestamp(),
      }).catch((err) =>
        handleFirestoreError(err, OperationType.UPDATE, `categories/${cat.id}`)
      );
      await logAdminActivity(user, {
        action: 'CATEGORY_UPDATED',
        targetType: 'category',
        targetId: cat.id,
        summary: `${!cat.enabled ? 'Enabled' : 'Disabled'} category "${cat.name}"`,
      });
      await onRefresh();
    } catch (err) {
      onBanner(
        'error',
        err instanceof Error ? err.message : 'Unable to update category.'
      );
    }
  };

  const handleDelete = async (cat: Category) => {
    if (!user) return;
    try {
      await deleteDoc(doc(db, 'categories', cat.id)).catch((err) =>
        handleFirestoreError(err, OperationType.DELETE, `categories/${cat.id}`)
      );
      await logAdminActivity(user, {
        action: 'CATEGORY_DELETED',
        targetType: 'category',
        targetId: cat.id,
        summary: `Deleted category "${cat.name}"`,
      });
      onBanner('success', `Deleted category "${cat.name}".`);
      await onRefresh();
    } catch (err) {
      onBanner(
        'error',
        err instanceof Error ? err.message : 'Unable to delete category.'
      );
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-7 glass-panel rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-white">
            Application Categories ({categories.length})
          </h3>
          {categories.length === 0 && (
            <button
              type="button"
              disabled={saving}
              onClick={handleSeedDefaults}
              className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-500 cursor-pointer"
            >
              Add Starter Categories
            </button>
          )}
        </div>
        {categories.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            No custom categories configured yet.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.07]">
            {categories.map((cat) => (
              <div
                key={cat.id}
                className="px-5 py-3 flex items-center justify-between gap-4"
              >
                <div>
                  <div className="text-sm font-medium text-white">
                    {cat.name}
                  </div>
                  <div className="text-xs text-slate-400 font-mono">
                    Order #{cat.sortOrder} · {cat.iconKey} ·{' '}
                    {cat.enabled ? 'Enabled' : 'Disabled'}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleEnabled(cat)}
                    className="px-2.5 py-1 text-xs font-medium text-slate-200 bg-white/[0.06] rounded-lg hover:bg-white/10 cursor-pointer"
                  >
                    {cat.enabled ? 'Disable' : 'Enable'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(cat)}
                    aria-label={`Delete ${cat.name}`}
                    className="p-1.5 text-slate-400 hover:text-red-300 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <form
        onSubmit={handleCreate}
        className="lg:col-span-5 glass-panel rounded-2xl p-6 space-y-4"
      >
        <h3 className="font-display text-sm font-semibold text-white">
          Create Category
        </h3>
        <div>
          <label className="block text-xs text-slate-300 mb-1">
            Category Name
          </label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="AI & Assistant"
            className="w-full px-3 py-2 text-sm glass-input rounded-xl"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-slate-300 mb-1">
              Icon Key
            </label>
            <input
              type="text"
              value={iconKey}
              onChange={(e) => setIconKey(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono glass-input rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">
              Sort Order
            </label>
            <input
              type="number"
              value={sortOrder}
              onChange={(e) => setSortOrder(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums glass-input rounded-xl"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-500 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Add Category
        </button>
      </form>
    </div>
  );
}

/* ============================================================================
 * Announcements Manager
 * ========================================================================= */
export function AnnouncementsManager({
  announcements,
  onRefresh,
  onBanner,
}: {
  announcements: Announcement[];
  onRefresh: () => Promise<void>;
  onBanner: (t: 'success' | 'error', msg: string) => void;
}) {
  const { user } = useAuth();
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [priority, setPriority] = useState<'normal' | 'high'>('normal');
  const [status, setStatus] = useState<'published' | 'draft'>('published');
  const [expiresAt, setExpiresAt] = useState('');
  const [saving, setSaving] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (title.trim().length < 3 || message.trim().length < 5) {
      onBanner('error', 'Enter a valid announcement title and message.');
      return;
    }
    setSaving(true);
    try {
      const id = createDocId('ann');
      await setDoc(doc(db, 'announcements', id), {
        title: title.trim(),
        message: message.trim(),
        priority,
        status,
        expiresAt: expiresAt ? Timestamp.fromDate(new Date(expiresAt)) : null,
        ownerId: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch((err) =>
        handleFirestoreError(err, OperationType.CREATE, `announcements/${id}`)
      );
      await logAdminActivity(user, {
        action: 'ANNOUNCEMENT_CREATED',
        targetType: 'announcement',
        targetId: id,
        summary: `Created announcement "${title.trim()}" (${status})`,
      });
      setTitle('');
      setMessage('');
      setExpiresAt('');
      onBanner('success', 'Announcement saved.');
      await onRefresh();
    } catch (err) {
      onBanner(
        'error',
        err instanceof Error ? err.message : 'Unable to create announcement.'
      );
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (ann: Announcement) => {
    if (!user) return;
    const next = ann.status === 'published' ? 'draft' : 'published';
    await updateDoc(doc(db, 'announcements', ann.id), {
      status: next,
      updatedAt: serverTimestamp(),
    });
    await logAdminActivity(user, {
      action: 'ANNOUNCEMENT_UPDATED',
      targetType: 'announcement',
      targetId: ann.id,
      summary: `Changed announcement "${ann.title}" to ${next}`,
    });
    await onRefresh();
  };

  const handleDelete = async (ann: Announcement) => {
    if (!user) return;
    await deleteDoc(doc(db, 'announcements', ann.id));
    await logAdminActivity(user, {
      action: 'ANNOUNCEMENT_DELETED',
      targetType: 'announcement',
      targetId: ann.id,
      summary: `Deleted announcement "${ann.title}"`,
    });
    await onRefresh();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-7 glass-panel rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10">
          <h3 className="font-display text-sm font-semibold text-white">
            Announcements ({announcements.length})
          </h3>
        </div>
        {announcements.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            No announcements created yet.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.07]">
            {announcements.map((ann) => (
              <div
                key={ann.id}
                className="p-5 flex items-start justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-white">
                      {ann.title}
                    </span>
                    <span className="text-xs text-blue-300 capitalize">
                      {ann.priority}
                    </span>
                    <StatusLabel status={ann.status} />
                  </div>
                  <p className="text-xs text-slate-300">{ann.message}</p>
                  {ann.expiresAt && (
                    <p className="text-xs text-slate-500 font-mono">
                      Expires {formatShortDate(ann.expiresAt)}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => toggleStatus(ann)}
                    className="px-2.5 py-1 text-xs font-medium text-slate-200 bg-white/[0.06] rounded-lg hover:bg-white/10 cursor-pointer"
                  >
                    {ann.status === 'published' ? 'Disable' : 'Publish'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(ann)}
                    className="p-1.5 text-slate-400 hover:text-red-300 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <form
        onSubmit={handleCreate}
        className="lg:col-span-5 glass-panel rounded-2xl p-6 space-y-4"
      >
        <h3 className="font-display text-sm font-semibold text-white">
          New Announcement
        </h3>
        <div>
          <label className="block text-xs text-slate-300 mb-1">Title</label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Release Update"
            className="w-full px-3 py-2 text-sm glass-input rounded-xl"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-300 mb-1">Message</label>
          <textarea
            rows={3}
            required
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full px-3 py-2 text-sm glass-input rounded-xl"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-slate-300 mb-1">Priority</label>
            <select
              value={priority}
              onChange={(e) =>
                setPriority(e.target.value as 'normal' | 'high')
              }
              className="w-full px-3 py-2 text-sm glass-input rounded-xl"
            >
              <option value="normal">Normal</option>
              <option value="high">High</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">Status</label>
            <select
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as 'published' | 'draft')
              }
              className="w-full px-3 py-2 text-sm glass-input rounded-xl"
            >
              <option value="published">Published</option>
              <option value="draft">Draft</option>
            </select>
          </div>
        </div>
        <div>
          <label className="block text-xs text-slate-300 mb-1">
            Expiration (Optional)
          </label>
          <input
            type="datetime-local"
            value={expiresAt}
            onChange={(e) => setExpiresAt(e.target.value)}
            className="w-full px-3 py-2 text-sm glass-input rounded-xl"
          />
        </div>
        <button
          type="submit"
          disabled={saving}
          className="w-full px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-500 cursor-pointer"
        >
          Save Announcement
        </button>
      </form>
    </div>
  );
}

/* ============================================================================
 * Inquiries Manager
 * ========================================================================= */
export function InquiriesManager({
  inquiries,
  onRefresh,
  onBanner,
}: {
  inquiries: Inquiry[];
  onRefresh: () => Promise<void>;
  onBanner: (t: 'success' | 'error', msg: string) => void;
}) {
  const { user } = useAuth();
  const [filter, setFilter] = useState<'all' | InquiryStatus>('all');
  const [selected, setSelected] = useState<Inquiry | null>(null);
  const [statusDraft, setStatusDraft] = useState<InquiryStatus>('new');
  const [noteDraft, setNoteDraft] = useState('');
  const [saving, setSaving] = useState(false);

  const visible = inquiries.filter((i) => filter === 'all' || i.status === filter);

  const openReview = (inq: Inquiry) => {
    setSelected(inq);
    setStatusDraft(inq.status);
    setNoteDraft(inq.adminNote || '');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !user) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'inquiries', selected.id), {
        status: statusDraft,
        adminNote: noteDraft.trim().slice(0, VALIDATION_LIMITS.inquiry.adminNoteMax),
        updatedAt: serverTimestamp(),
      });
      await logAdminActivity(user, {
        action: 'INQUIRY_UPDATED',
        targetType: 'inquiry',
        targetId: selected.id,
        summary: `Updated inquiry from ${selected.name} to ${statusDraft}`,
      });
      setSelected(null);
      onBanner('success', 'Inquiry updated.');
      await onRefresh();
    } catch (err) {
      onBanner(
        'error',
        err instanceof Error ? err.message : 'Unable to update inquiry.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (inq: Inquiry) => {
    if (!user) return;
    await deleteDoc(doc(db, 'inquiries', inq.id));
    await logAdminActivity(user, {
      action: 'INQUIRY_DELETED',
      targetType: 'inquiry',
      targetId: inq.id,
      summary: `Deleted inquiry from ${inq.name}`,
    });
    if (selected?.id === inq.id) setSelected(null);
    onBanner('success', `Deleted inquiry from ${inq.name}.`);
    await onRefresh();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-white/[0.04] border border-white/10 rounded-xl">
          {(['all', 'new', 'reviewed', 'archived'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setFilter(s)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg capitalize cursor-pointer ${
                filter === s
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
        <span className="font-mono text-xs text-slate-400 tabular-nums">
          {visible.length} inquiries
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 glass-panel rounded-2xl overflow-hidden">
          {visible.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-400">
              No inquiries match this filter.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.07]">
              {visible.map((inq) => (
                <div
                  key={inq.id}
                  className="p-4 sm:px-5 flex items-center justify-between gap-4 hover:bg-white/[0.03]"
                >
                  <button
                    type="button"
                    onClick={() => openReview(inq)}
                    className="text-left min-w-0 flex-1 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="text-sm font-semibold text-white truncate">
                        {inq.name}
                      </span>
                      <StatusLabel status={inq.status} />
                    </div>
                    <div className="text-xs text-slate-400 truncate mt-0.5">
                      {inq.subject || inq.projectType || 'Inquiry'} · {inq.email}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(inq)}
                    aria-label={`Delete inquiry from ${inq.name}`}
                    className="p-1.5 text-slate-400 hover:text-red-300 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 glass-panel rounded-2xl p-6">
          {!selected ? (
            <div className="text-sm text-slate-400">
              Select an inquiry on the left to inspect its message and update triage status.
            </div>
          ) : (
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <div className="text-sm font-semibold text-white">
                  {selected.name}
                </div>
                <div className="text-xs text-slate-400">
                  {selected.email} · {formatShortDate(selected.createdAt)}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-black/40 border border-white/[0.07] text-xs sm:text-sm text-slate-200 whitespace-pre-wrap">
                {selected.message}
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  Status
                </label>
                <select
                  value={statusDraft}
                  onChange={(e) =>
                    setStatusDraft(e.target.value as InquiryStatus)
                  }
                  className="w-full px-3 py-2 text-sm glass-input rounded-xl"
                >
                  <option value="new">New</option>
                  <option value="reviewed">Reviewed</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  Internal Note
                </label>
                <textarea
                  rows={3}
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  className="w-full px-3 py-2 text-sm glass-input rounded-xl"
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-500 cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save Inquiry Status'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * Website CMS Settings Manager
 * ========================================================================= */
export function CmsSettingsManager({
  initialConfig,
  onRefresh,
  onBanner,
}: {
  initialConfig: SiteConfig;
  onRefresh: () => Promise<void>;
  onBanner: (t: 'success' | 'error', msg: string) => void;
}) {
  const { user } = useAuth();
  const [cfg, setCfg] = useState<SiteConfig>({
    ...DEFAULT_SITE_CONFIG,
    ...initialConfig,
  });
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!EMAIL_REGEX.test(cfg.contactEmail.trim())) {
      onBanner('error', 'Enter a valid contact email.');
      return;
    }
    setSaving(true);
    try {
      await setDoc(doc(db, 'site_config', 'public'), {
        heroHeadline: cfg.heroHeadline.trim(),
        heroSubheadline: cfg.heroSubheadline.trim(),
        primaryCtaLabel: cfg.primaryCtaLabel.trim(),
        contactEmail: cfg.contactEmail.trim(),
        aboutVision: (cfg.aboutVision || '').trim(),
        aboutMission: (cfg.aboutMission || '').trim(),
        aboutPhilosophy: (cfg.aboutPhilosophy || '').trim(),
        footerText: (cfg.footerText || '').trim(),
        maintenanceNotice: (cfg.maintenanceNotice || '').trim(),
        seoTitle: (cfg.seoTitle || '').trim(),
        seoDescription: (cfg.seoDescription || '').trim(),
        githubUrl: (cfg.githubUrl || '').trim(),
        xUrl: (cfg.xUrl || '').trim(),
        websiteUrl: (cfg.websiteUrl || '').trim(),
        privacyPolicy: (cfg.privacyPolicy || '').trim(),
        termsOfService: (cfg.termsOfService || '').trim(),
        updatedBy: user.uid,
        updatedAt: serverTimestamp(),
      }).catch((err) =>
        handleFirestoreError(err, OperationType.WRITE, 'site_config/public')
      );

      await logAdminActivity(user, {
        action: 'SITE_SETTINGS_UPDATED',
        targetType: 'site_config',
        targetId: 'public',
        summary: 'Published updates to website copy, SEO metadata, and policies',
      });

      onBanner('success', 'Website CMS settings published.');
      await onRefresh();
    } catch (err) {
      onBanner(
        'error',
        err instanceof Error ? err.message : 'Unable to save CMS settings.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="glass-panel rounded-2xl p-6 sm:p-8 space-y-6">
      <div>
        <h3 className="font-display text-lg font-semibold text-white">
          Website Content & SEO Management
        </h3>
        <p className="text-xs text-slate-400 mt-0.5">
          All public text, announcements, SEO metadata, and legal policies update live from Firestore.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs text-slate-300 mb-1">
            Homepage Headline
          </label>
          <input
            type="text"
            required
            value={cfg.heroHeadline}
            onChange={(e) => setCfg({ ...cfg, heroHeadline: e.target.value })}
            className="w-full px-3.5 py-2 text-sm glass-input rounded-xl"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-300 mb-1">
            Primary CTA Label
          </label>
          <input
            type="text"
            required
            value={cfg.primaryCtaLabel}
            onChange={(e) => setCfg({ ...cfg, primaryCtaLabel: e.target.value })}
            className="w-full px-3.5 py-2 text-sm glass-input rounded-xl"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs text-slate-300 mb-1">
          Homepage Description
        </label>
        <textarea
          rows={2}
          required
          value={cfg.heroSubheadline}
          onChange={(e) => setCfg({ ...cfg, heroSubheadline: e.target.value })}
          className="w-full px-3.5 py-2 text-sm glass-input rounded-xl"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs text-slate-300 mb-1">
            Contact Email
          </label>
          <input
            type="email"
            required
            value={cfg.contactEmail}
            onChange={(e) => setCfg({ ...cfg, contactEmail: e.target.value })}
            className="w-full px-3.5 py-2 text-sm glass-input rounded-xl"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-300 mb-1">
            Maintenance Notice (Leave empty to hide)
          </label>
          <input
            type="text"
            value={cfg.maintenanceNotice || ''}
            onChange={(e) =>
              setCfg({ ...cfg, maintenanceNotice: e.target.value })
            }
            placeholder="Optional sitewide banner..."
            className="w-full px-3.5 py-2 text-sm glass-input rounded-xl"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs text-slate-300 mb-1">SEO Title</label>
          <input
            type="text"
            value={cfg.seoTitle || ''}
            onChange={(e) => setCfg({ ...cfg, seoTitle: e.target.value })}
            className="w-full px-3.5 py-2 text-sm glass-input rounded-xl"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-300 mb-1">
            SEO Description
          </label>
          <input
            type="text"
            value={cfg.seoDescription || ''}
            onChange={(e) => setCfg({ ...cfg, seoDescription: e.target.value })}
            className="w-full px-3.5 py-2 text-sm glass-input rounded-xl"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          <label className="block text-xs text-slate-300 mb-1">
            About Vision
          </label>
          <textarea
            rows={3}
            value={cfg.aboutVision || ''}
            onChange={(e) => setCfg({ ...cfg, aboutVision: e.target.value })}
            className="w-full px-3 py-2 text-xs glass-input rounded-xl"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-300 mb-1">
            About Mission
          </label>
          <textarea
            rows={3}
            value={cfg.aboutMission || ''}
            onChange={(e) => setCfg({ ...cfg, aboutMission: e.target.value })}
            className="w-full px-3 py-2 text-xs glass-input rounded-xl"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-300 mb-1">
            Development Philosophy
          </label>
          <textarea
            rows={3}
            value={cfg.aboutPhilosophy || ''}
            onChange={(e) => setCfg({ ...cfg, aboutPhilosophy: e.target.value })}
            className="w-full px-3 py-2 text-xs glass-input rounded-xl"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          <label className="block text-xs text-slate-300 mb-1">
            Footer Text
          </label>
          <input
            type="text"
            value={cfg.footerText || ''}
            onChange={(e) => setCfg({ ...cfg, footerText: e.target.value })}
            className="w-full px-3 py-2 text-sm glass-input rounded-xl"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-300 mb-1">
            GitHub URL (Optional)
          </label>
          <input
            type="url"
            value={cfg.githubUrl || ''}
            onChange={(e) => setCfg({ ...cfg, githubUrl: e.target.value })}
            className="w-full px-3 py-2 text-sm glass-input rounded-xl"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-300 mb-1">
            X / Social URL (Optional)
          </label>
          <input
            type="url"
            value={cfg.xUrl || ''}
            onChange={(e) => setCfg({ ...cfg, xUrl: e.target.value })}
            className="w-full px-3 py-2 text-sm glass-input rounded-xl"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs text-slate-300 mb-1">
            Privacy Policy Content
          </label>
          <textarea
            rows={5}
            value={cfg.privacyPolicy || ''}
            onChange={(e) => setCfg({ ...cfg, privacyPolicy: e.target.value })}
            className="w-full px-3 py-2 text-xs glass-input rounded-xl"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-300 mb-1">
            Terms of Service Content
          </label>
          <textarea
            rows={5}
            value={cfg.termsOfService || ''}
            onChange={(e) => setCfg({ ...cfg, termsOfService: e.target.value })}
            className="w-full px-3 py-2 text-xs glass-input rounded-xl"
          />
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-500 disabled:opacity-60 cursor-pointer"
        >
          <CheckCircle2 className="w-4 h-4" />
          {saving ? 'Publishing...' : 'Publish Website Settings'}
        </button>
      </div>
    </form>
  );
}

/* ============================================================================
 * Activity Logs View
 * ========================================================================= */
export interface ServerAuditEntry {
  id: string;
  timestamp: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  actorUid: string;
  actorEmail: string;
  ip?: string;
  prevHash: string;
  entryHash: string;
}

export interface ServerAuditSnapshot {
  chainValid: boolean;
  entries: ServerAuditEntry[];
}

export function ActivityLogsView({
  logs,
  serverAudit,
}: {
  logs: AdminActivity[];
  serverAudit?: ServerAuditSnapshot | null;
}) {
  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-white">
              Tamper-Evident Server Audit Trail ({serverAudit?.entries.length ?? 0})
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Append-only SHA-256 hash-chained log recorded on the Express API server.
            </p>
          </div>
          {serverAudit && (
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border ${
                serverAudit.chainValid
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-red-500/15 border-red-500/35 text-red-200'
              }`}
            >
              {serverAudit.chainValid ? (
                <>
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Hash Chain Verified
                </>
              ) : (
                <>
                  <ShieldAlert className="w-3.5 h-3.5" />
                  Integrity Alert: Chain Mismatch
                </>
              )}
            </span>
          )}
        </div>
        {!serverAudit || serverAudit.entries.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            No server-side audit events recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.07]">
            {serverAudit.entries.map((entry) => (
              <div
                key={entry.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-sm text-white">{entry.summary}</div>
                  <div className="text-xs text-slate-400 font-mono truncate">
                    {entry.action} · {entry.targetType}:{entry.targetId} · {entry.actorEmail} · sha256:{entry.entryHash.slice(0, 12)}
                  </div>
                </div>
                <div className="font-mono text-xs text-slate-400 tabular-nums shrink-0">
                  {formatDateTime(new Date(entry.timestamp))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="glass-panel rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10">
          <h3 className="font-display text-sm font-semibold text-white">
            Immutable Firestore Activity Logs ({logs.length})
          </h3>
        </div>
        {logs.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            No administrative events recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.07]">
            {logs.map((log) => (
              <div
                key={log.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div>
                  <div className="text-sm text-white">{log.summary}</div>
                  <div className="text-xs text-slate-400 font-mono">
                    {log.action} · {log.targetType}:{log.targetId} · {log.actorEmail}
                  </div>
                </div>
                <div className="font-mono text-xs text-slate-400 tabular-nums shrink-0">
                  {formatDateTime(log.createdAt)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
 * Security & Backups View
 * ========================================================================= */
interface BackupValidationResult {
  valid: boolean;
  errors: string[];
  sha256: string;
  counts: {
    apps: number;
    categories: number;
    announcements: number;
  };
  previewApps: { id: string; title: string; slug: string; status: string }[];
}

interface ParsedBackupBundle {
  exportedAt?: string;
  platform?: string;
  apps?: Record<string, unknown>[];
  categories?: Record<string, unknown>[];
  announcements?: Record<string, unknown>[];
  siteConfig?: Record<string, unknown>;
  storageStats?: unknown;
}

export function SecurityBackupsView({
  apps,
  categories,
  announcements,
  siteConfig,
  storageStats,
  onRefresh,
  onBanner,
}: {
  apps: AppItem[];
  categories: Category[];
  announcements: Announcement[];
  siteConfig: SiteConfig;
  storageStats: StorageStats | null;
  onRefresh: () => Promise<void>;
  onBanner: (t: 'success' | 'error', msg: string) => void;
}) {
  const { user, serverVerified, getIdToken, revokeAllSessions } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [savingSnapshot, setSavingSnapshot] = useState(false);
  const [validatingBackup, setValidatingBackup] = useState(false);
  const [restoringDrafts, setRestoringDrafts] = useState(false);
  const [parsedBundle, setParsedBundle] = useState<ParsedBackupBundle | null>(null);
  const [validationResult, setValidationResult] = useState<BackupValidationResult | null>(
    null
  );

  const buildBackupBundle = () => ({
    exportedAt: new Date().toISOString(),
    platform: 'LT APPS',
    apps,
    categories,
    announcements,
    siteConfig,
    storageStats,
  });

  const handleExportBackup = () => {
    const bundle = buildBackupBundle();
    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lt-apps-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleSaveServerSnapshot = async () => {
    if (!user) return;
    setSavingSnapshot(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Authentication token unavailable.');
      const res = await fetch(apiUrl('/api/admin/backup/snapshot'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-LT-Client': 'lt-apps-web',
        },
        body: JSON.stringify(buildBackupBundle()),
      });
      const data = (await res.json().catch(() => ({}))) as {
        fileName?: string;
        sha256?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to store server backup snapshot.');
      }
      await logAdminActivity(user, {
        action: 'BACKUP_SNAPSHOT_CREATED',
        targetType: 'backup',
        targetId: data.fileName || 'snapshot',
        summary: `Created private server snapshot ${data.fileName || ''}`.trim(),
      });
      onBanner(
        'success',
        `Saved private snapshot ${data.fileName} (SHA-256 ${data.sha256?.slice(0, 12)}...).`
      );
    } catch (err) {
      onBanner(
        'error',
        err instanceof Error ? err.message : 'Unable to save server snapshot.'
      );
    } finally {
      setSavingSnapshot(false);
    }
  };

  const handleValidateBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      onBanner('error', 'Backup JSON exceeds 2 MB limit.');
      return;
    }

    setValidatingBackup(true);
    setValidationResult(null);
    setParsedBundle(null);

    try {
      const text = await file.text();
      const json = JSON.parse(text) as ParsedBackupBundle;
      const token = await getIdToken();
      if (!token) throw new Error('Authentication token unavailable.');

      const res = await fetch(apiUrl('/api/admin/backup/validate'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-LT-Client': 'lt-apps-web',
        },
        body: JSON.stringify(json),
      });
      const data = (await res.json().catch(() => ({}))) as BackupValidationResult & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Backup validation failed.');
      }

      setParsedBundle(json);
      setValidationResult(data);
      if (data.valid) {
        onBanner(
          'success',
          `Dry-run validated ${data.counts.apps} apps and ${data.counts.categories} categories (no data modified).`
        );
      } else {
        onBanner(
          'error',
          `Backup validation reported ${data.errors.length} issue(s).`
        );
      }
    } catch (err) {
      onBanner(
        'error',
        err instanceof Error ? err.message : 'Unable to parse or validate backup JSON.'
      );
    } finally {
      setValidatingBackup(false);
    }
  };

  const missingCategories =
    parsedBundle?.categories?.filter((c) => {
      const id = typeof c.id === 'string' ? c.id : '';
      const slug = typeof c.slug === 'string' ? c.slug : '';
      return (
        id &&
        !categories.some((existing) => existing.id === id || existing.slug === slug)
      );
    }) || [];

  const missingApps =
    parsedBundle?.apps?.filter((a) => {
      const id = typeof a.id === 'string' ? a.id : '';
      const slug = typeof a.slug === 'string' ? a.slug : '';
      const pkg = typeof a.packageName === 'string' ? a.packageName : '';
      return (
        id &&
        !apps.some(
          (existing) =>
            existing.id === id ||
            existing.slug === slug ||
            (pkg && existing.packageName === pkg)
        )
      );
    }) || [];

  const handleRestoreMissingDrafts = async () => {
    if (!user || !parsedBundle || !validationResult?.valid) return;
    if (missingCategories.length === 0 && missingApps.length === 0) return;

    setRestoringDrafts(true);
    try {
      const batch = writeBatch(db);
      let restoredCount = 0;

      for (const cat of missingCategories.slice(0, 40)) {
        const id = String(cat.id);
        const name = String(cat.name || 'Category').slice(0, 60);
        const slug = slugify(String(cat.slug || name)) || 'category';
        batch.set(doc(db, 'categories', id), {
          name,
          slug,
          iconKey: String(cat.iconKey || 'grid').slice(0, 40),
          sortOrder:
            typeof cat.sortOrder === 'number'
              ? Math.max(0, Math.min(1000, cat.sortOrder))
              : 0,
          enabled: Boolean(cat.enabled),
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        restoredCount += 1;
      }

      for (const app of missingApps.slice(0, 40)) {
        const id = String(app.id);
        const title = String(app.title || 'Restored App').slice(0, 100);
        const slug = slugify(String(app.slug || title)) || 'restored-app';
        batch.set(doc(db, 'apps', id), {
          title,
          slug,
          packageName:
            typeof app.packageName === 'string' ? app.packageName.slice(0, 150) : '',
          category: String(app.category || 'Utilities').slice(0, 60),
          categoryId:
            typeof app.categoryId === 'string' ? app.categoryId.slice(0, 128) : '',
          shortDescription:
            typeof app.shortDescription === 'string'
              ? app.shortDescription.slice(0, 200)
              : '',
          fullDescription:
            typeof app.fullDescription === 'string'
              ? app.fullDescription.slice(0, 4000)
              : '',
          summary:
            typeof app.summary === 'string' ? app.summary.slice(0, 400) : '',
          imageKey:
            typeof app.imageKey === 'string' &&
            [
              'analytics',
              'commerce',
              'workflow',
              'studio',
              'obsidian',
              'preview_one',
              'preview_two',
            ].includes(app.imageKey)
              ? app.imageKey
              : 'obsidian',
          iconUrl: typeof app.iconUrl === 'string' ? app.iconUrl.slice(0, 300) : '',
          coverUrl: typeof app.coverUrl === 'string' ? app.coverUrl.slice(0, 300) : '',
          currentVersionName:
            typeof app.currentVersionName === 'string'
              ? app.currentVersionName.slice(0, 40)
              : '',
          currentVersionCode:
            typeof app.currentVersionCode === 'number' && app.currentVersionCode >= 0
              ? app.currentVersionCode
              : 0,
          apkStorageId:
            typeof app.apkStorageId === 'string' ? app.apkStorageId.slice(0, 128) : '',
          apkFileName:
            typeof app.apkFileName === 'string' ? app.apkFileName.slice(0, 160) : '',
          apkSizeBytes:
            typeof app.apkSizeBytes === 'number' && app.apkSizeBytes >= 0
              ? app.apkSizeBytes
              : 0,
          apkSha256:
            typeof app.apkSha256 === 'string' ? app.apkSha256.slice(0, 128) : '',
          apkVerifiedZip: Boolean(app.apkVerifiedZip),
          whatsNew:
            typeof app.whatsNew === 'string' ? app.whatsNew.slice(0, 2000) : '',
          releaseNotes:
            typeof app.releaseNotes === 'string' ? app.releaseNotes.slice(0, 2000) : '',
          showPreviousVersions: Boolean(app.showPreviousVersions),
          status: 'draft',
          featured: false,
          ownerId: user.uid,
          publishedAt: null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        restoredCount += 1;
      }

      await batch
        .commit()
        .catch((err) => handleFirestoreError(err, OperationType.WRITE, 'apps'));

      await logAdminActivity(user, {
        action: 'BACKUP_DRAFTS_RESTORED',
        targetType: 'backup',
        targetId: validationResult.sha256.slice(0, 16),
        summary: `Restored ${missingApps.length} missing app draft(s) and ${missingCategories.length} category record(s)`,
      });

      onBanner(
        'success',
        `Restored ${restoredCount} missing record(s) safely as private drafts without altering existing entries.`
      );
      setParsedBundle(null);
      setValidationResult(null);
      await onRefresh();
    } catch (err) {
      onBanner(
        'error',
        err instanceof Error ? err.message : 'Unable to restore backup drafts.'
      );
    } finally {
      setRestoringDrafts(false);
    }
  };

  const handleRevokeSessions = async () => {
    setRevoking(true);
    try {
      await revokeAllSessions();
    } finally {
      setRevoking(false);
      setConfirmRevoke(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-panel rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2.5 text-emerald-300">
            <ShieldCheck className="w-5 h-5" />
            <h3 className="font-display text-base font-semibold text-white">
              Owner-Only Publishing Security
            </h3>
          </div>
          <div className="space-y-2.5 text-xs sm:text-sm text-slate-300">
            <div>
              <span className="text-slate-400">Verified Owner Account: </span>
              <span className="text-white font-medium">{user?.email}</span>
            </div>
            <div>
              <span className="text-slate-400">Firebase Auth UID: </span>
              <span className="font-mono text-xs text-slate-200">{user?.uid}</span>
            </div>
            <div>
              <span className="text-slate-400">Server Token Verification: </span>
              <span className="text-emerald-300">
                {serverVerified ? 'Active (verifyIdToken enforced)' : 'Pending'}
              </span>
            </div>
            <p className="text-xs text-slate-400 pt-2 leading-relaxed">
              Public registration, third-party APK uploads, and client-side role elevation are disabled at both the Express API layer and Cloud Firestore security rules.
            </p>
          </div>

          <div className="pt-3 border-t border-white/10">
            {!confirmRevoke ? (
              <button
                type="button"
                onClick={() => setConfirmRevoke(true)}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-red-200 bg-red-500/10 border border-red-500/30 rounded-xl hover:bg-red-500/20 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Revoke All Active API Sessions
              </button>
            ) : (
              <div className="p-3.5 rounded-xl bg-red-950/50 border border-red-500/35 space-y-3">
                <p className="text-xs text-red-200">
                  This immediately invalidates all existing API session tokens issued before now and signs you out of this console. Continue?
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={revoking}
                    onClick={handleRevokeSessions}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-500 cursor-pointer"
                  >
                    {revoking ? 'Revoking...' : 'Confirm Revoke & Sign Out'}
                  </button>
                  <button
                    type="button"
                    disabled={revoking}
                    onClick={() => setConfirmRevoke(false)}
                    className="px-3 py-1.5 text-xs text-slate-300 hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2.5 text-blue-300">
            <HardDrive className="w-5 h-5" />
            <h3 className="font-display text-base font-semibold text-white">
              Storage Usage & Data Backup
            </h3>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.07]">
              <div className="text-slate-400">Stored APK Binaries</div>
              <div className="mt-1 font-mono text-base font-semibold text-white tabular-nums">
                {storageStats ? storageStats.apkFileCount : '—'} (
                {storageStats ? formatBytes(storageStats.totalApkBytes) : '—'})
              </div>
            </div>
            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.07]">
              <div className="text-slate-400">Stored Media Assets</div>
              <div className="mt-1 font-mono text-base font-semibold text-white tabular-nums">
                {storageStats ? storageStats.mediaFileCount : '—'} (
                {storageStats ? formatBytes(storageStats.totalMediaBytes) : '—'})
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={handleExportBackup}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-500 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Export JSON Snapshot
            </button>
            <button
              type="button"
              disabled={savingSnapshot}
              onClick={handleSaveServerSnapshot}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-200 bg-white/[0.06] border border-white/10 rounded-xl hover:bg-white/10 disabled:opacity-50 cursor-pointer"
            >
              <Server className="w-4 h-4" />
              {savingSnapshot ? 'Saving...' : 'Save Private Server Snapshot'}
            </button>
          </div>
        </div>
      </div>

      {/* Dry-Run Validation & Non-Destructive Draft Restore */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 glass-panel rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-slate-100">
              <FileJson className="w-4 h-4 text-blue-400" />
              <h3 className="font-display text-sm font-semibold">
                Dry-Run Backup Validation & Safe Draft Restore
              </h3>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleValidateBackupFile}
              className="hidden"
            />
            <button
              type="button"
              disabled={validatingBackup}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-white/[0.08] border border-white/15 rounded-xl hover:bg-white/15 disabled:opacity-50 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              {validatingBackup ? 'Validating...' : 'Select Backup (.json)'}
            </button>
          </div>

          <p className="text-xs text-slate-400 leading-relaxed">
            Runs server-side schema and object-safety checks without modifying live Firestore records. Missing entries can then be restored safely as private drafts without overwriting existing apps.
          </p>

          {validationResult && (
            <div className="p-4 rounded-xl bg-black/40 border border-white/10 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`font-semibold ${
                    validationResult.valid ? 'text-emerald-300' : 'text-red-300'
                  }`}
                >
                  {validationResult.valid
                    ? 'Validation Passed'
                    : `Validation Failed (${validationResult.errors.length} issue(s))`}
                </span>
                <span className="font-mono text-slate-400">
                  sha256:{validationResult.sha256.slice(0, 12)}
                </span>
              </div>

              <div className="text-slate-300 font-mono">
                Bundle records: {validationResult.counts.apps} apps ·{' '}
                {validationResult.counts.categories} categories ·{' '}
                {validationResult.counts.announcements} announcements
              </div>

              {validationResult.errors.length > 0 && (
                <ul className="space-y-1 text-red-200 list-disc pl-4">
                  {validationResult.errors.slice(0, 8).map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              )}

              {validationResult.valid && (
                <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-slate-300">
                    Missing from active workspace: {missingApps.length} app(s),{' '}
                    {missingCategories.length} category(ies)
                  </span>
                  <button
                    type="button"
                    disabled={
                      restoringDrafts ||
                      (missingApps.length === 0 && missingCategories.length === 0)
                    }
                    onClick={handleRestoreMissingDrafts}
                    className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 rounded-xl hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
                  >
                    {restoringDrafts
                      ? 'Restoring Drafts...'
                      : 'Import Missing Records as Drafts'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 glass-panel rounded-2xl p-6 space-y-3">
          <div className="flex items-center gap-2 text-amber-300">
            <AlertTriangle className="w-4 h-4" />
            <h3 className="font-display text-sm font-semibold text-white">
              Recovery Procedure
            </h3>
          </div>
          <ol className="space-y-2 text-xs text-slate-300 list-decimal pl-4 leading-relaxed">
            <li>
              Save periodic snapshots locally (<code className="font-mono text-slate-200">Export JSON Snapshot</code>) and on the server (<code className="font-mono text-slate-200">storage/backups/</code>) alongside <code className="font-mono text-slate-200">storage/apks/</code>.
            </li>
            <li>
              To roll back a bad APK release without losing users, open <strong className="text-white">Versions &amp; APKs</strong> and activate a prior verified build.
            </li>
            <li>
              To recover deleted listings, run a dry-run validation above and import missing records as drafts, then verify each SHA-256 before publishing.
            </li>
            <li>
              If unauthorized access is suspected, click <strong className="text-white">Revoke All Active API Sessions</strong> and rotate Google account &amp; service credentials immediately.
            </li>
          </ol>
        </div>
      </div>
    </div>
  );
}
