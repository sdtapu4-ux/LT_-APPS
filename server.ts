import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { Express, NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { DecodedIdToken, getAuth } from 'firebase-admin/auth';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { detectImageExtension, inspectApkFile } from './server/apkInspector.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CONFIG_PATH = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')) as {
  projectId: string;
  firestoreDatabaseId?: string;
};

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

const OWNER_EMAIL = (
  process.env.LT_OWNER_EMAIL || 'sdtapu95@gmail.com'
).toLowerCase();

const CHECK_TOKEN_REVOCATION = process.env.LT_CHECK_TOKEN_REVOCATION === 'true';

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_MEDIA_FILENAME_REGEX = /^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp)$/;
const SAFE_SLUG_REGEX = /^[a-z0-9-]{2,80}$/;
const SAFE_PACKAGE_REGEX = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/;
const MAX_APK_BYTES = 150 * 1024 * 1024;
const MAX_MEDIA_BYTES = 5 * 1024 * 1024;

export interface ServerAuditEntry {
  id: string;
  timestamp: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  actorUid: string;
  actorEmail: string;
  ip: string;
  prevHash: string;
  entryHash: string;
}

interface AuthStateStore {
  revokedTokenHashes: Record<string, number>;
  revokedBeforeAuthTime: Record<string, number>;
}

interface DownloadAnalyticsStore {
  countsByApp: Record<string, number>;
  countsByVersion: Record<string, number>;
  lastDownloadAt: Record<string, string>;
}

export interface CreateAppOptions {
  storageRoot?: string;
  verifyToken?: (token: string, checkRevoked?: boolean) => Promise<DecodedIdToken>;
  fetchFirestoreDoc?: (
    collectionName: string,
    docId: string
  ) => Promise<Record<string, unknown> | null>;
  fetchPublishedApps?: () => Promise<{ slug: string; updatedAt?: string }[]>;
  disableVite?: boolean;
}

function escapeXml(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function resolveSafePath(baseDir: string, fileName: string): string | null {
  const resolved = path.resolve(baseDir, fileName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

function hasDangerousKeys(obj: unknown, depth = 0): boolean {
  if (depth > 8 || obj === null || typeof obj !== 'object') return false;
  if (Array.isArray(obj)) {
    return obj.some((item) => hasDangerousKeys(item, depth + 1));
  }
  const record = obj as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return true;
    }
    if (hasDangerousKeys(record[key], depth + 1)) {
      return true;
    }
  }
  return false;
}

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

type FirestoreField =
  | { stringValue: string }
  | { integerValue: string }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { arrayValue: { values?: FirestoreField[] } };

function decodeFirestoreFields(
  fields?: Record<string, FirestoreField>
): Record<string, unknown> {
  if (!fields) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if ('stringValue' in v) out[k] = v.stringValue;
    else if ('integerValue' in v) out[k] = Number(v.integerValue);
    else if ('booleanValue' in v) out[k] = v.booleanValue;
    else if ('timestampValue' in v) out[k] = v.timestampValue;
  }
  return out;
}

async function defaultFetchPublicFirestoreDoc(
  collectionName: string,
  docId: string
): Promise<Record<string, unknown> | null> {
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${encodeURIComponent(dbId)}/documents/${encodeURIComponent(
    collectionName
  )}/${encodeURIComponent(docId)}`;

  const resp = await fetch(url);
  if (!resp.ok) {
    return null;
  }
  const json = (await resp.json()) as { fields?: Record<string, FirestoreField> };
  return decodeFirestoreFields(json.fields);
}

async function defaultFetchPublishedAppsForSitemap(): Promise<
  { slug: string; updatedAt?: string }[]
> {
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${encodeURIComponent(dbId)}/documents:runQuery`;

  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'apps' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'status' },
              op: 'EQUAL',
              value: { stringValue: 'published' },
            },
          },
          limit: 100,
        },
      }),
    });
    if (!resp.ok) return [];
    const rows = (await resp.json()) as Array<{
      document?: { name: string; fields?: Record<string, FirestoreField> };
    }>;
    const results: { slug: string; updatedAt?: string }[] = [];
    for (const row of rows) {
      if (row.document?.fields) {
        const data = decodeFirestoreFields(row.document.fields);
        if (typeof data.slug === 'string' && SAFE_SLUG_REGEX.test(data.slug)) {
          results.push({
            slug: data.slug,
            updatedAt:
              typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
          });
        }
      }
    }
    return results;
  } catch {
    return [];
  }
}

interface AuthedRequest extends Request {
  adminToken?: DecodedIdToken;
  rawBearerToken?: string;
}

export async function createLtAppsApp(options: CreateAppOptions = {}): Promise<Express> {
  const STORAGE_ROOT = options.storageRoot
    ? path.resolve(options.storageRoot)
    : path.resolve(__dirname, 'storage');
  const APK_STORAGE_DIR = path.resolve(STORAGE_ROOT, 'apks');
  const MEDIA_STORAGE_DIR = path.resolve(STORAGE_ROOT, 'media');
  const TMP_UPLOAD_DIR = path.resolve(STORAGE_ROOT, 'tmp');
  const BACKUP_STORAGE_DIR = path.resolve(STORAGE_ROOT, 'backups');
  const ANALYTICS_FILE = path.resolve(STORAGE_ROOT, 'analytics.json');
  const AUTH_STATE_FILE = path.resolve(STORAGE_ROOT, 'auth_state.json');
  const AUDIT_LOG_FILE = path.resolve(STORAGE_ROOT, 'audit_log.ndjson');

  for (const dir of [
    STORAGE_ROOT,
    APK_STORAGE_DIR,
    MEDIA_STORAGE_DIR,
    TMP_UPLOAD_DIR,
    BACKUP_STORAGE_DIR,
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const verifyIdTokenFn =
    options.verifyToken ||
    ((token: string, checkRevoked?: boolean) =>
      adminAuth.verifyIdToken(token, checkRevoked));
  const fetchDocFn = options.fetchFirestoreDoc || defaultFetchPublicFirestoreDoc;
  const fetchPublishedFn =
    options.fetchPublishedApps || defaultFetchPublishedAppsForSitemap;

  function readAnalyticsStore(): DownloadAnalyticsStore {
    try {
      if (fs.existsSync(ANALYTICS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(ANALYTICS_FILE, 'utf8'));
        return {
          countsByApp: parsed.countsByApp || {},
          countsByVersion: parsed.countsByVersion || {},
          lastDownloadAt: parsed.lastDownloadAt || {},
        };
      }
    } catch {
      // Fallback to empty state
    }
    return { countsByApp: {}, countsByVersion: {}, lastDownloadAt: {} };
  }

  function recordVerifiedDownload(appId: string, versionId?: string) {
    const store = readAnalyticsStore();
    store.countsByApp[appId] = (store.countsByApp[appId] || 0) + 1;
    if (versionId) {
      store.countsByVersion[versionId] = (store.countsByVersion[versionId] || 0) + 1;
    }
    store.lastDownloadAt[appId] = new Date().toISOString();
    fs.writeFileSync(ANALYTICS_FILE, JSON.stringify(store, null, 2));
  }

  function readAuthState(): AuthStateStore {
    try {
      if (fs.existsSync(AUTH_STATE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(AUTH_STATE_FILE, 'utf8'));
        return {
          revokedTokenHashes: parsed.revokedTokenHashes || {},
          revokedBeforeAuthTime: parsed.revokedBeforeAuthTime || {},
        };
      }
    } catch {
      // Fallback
    }
    return { revokedTokenHashes: {}, revokedBeforeAuthTime: {} };
  }

  function writeAuthState(state: AuthStateStore) {
    // Prune expired token hashes older than 24h
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    const pruned: Record<string, number> = {};
    for (const [hash, ts] of Object.entries(state.revokedTokenHashes)) {
      if (ts > cutoff) pruned[hash] = ts;
    }
    state.revokedTokenHashes = pruned;
    fs.writeFileSync(AUTH_STATE_FILE, JSON.stringify(state, null, 2));
  }

  function readAuditEntries(): { entries: ServerAuditEntry[]; chainValid: boolean } {
    if (!fs.existsSync(AUDIT_LOG_FILE)) {
      return { entries: [], chainValid: true };
    }
    const raw = fs.readFileSync(AUDIT_LOG_FILE, 'utf8').trim();
    if (!raw) return { entries: [], chainValid: true };

    const lines = raw.split('\n').filter(Boolean);
    const entries: ServerAuditEntry[] = [];
    let expectedPrev = 'GENESIS';
    let chainValid = true;

    for (const line of lines) {
      try {
        const parsed = JSON.parse(line) as ServerAuditEntry;
        const canonical = JSON.stringify({
          id: parsed.id,
          timestamp: parsed.timestamp,
          action: parsed.action,
          targetType: parsed.targetType,
          targetId: parsed.targetId,
          summary: parsed.summary,
          actorUid: parsed.actorUid,
          actorEmail: parsed.actorEmail,
          ip: parsed.ip,
          prevHash: parsed.prevHash,
        });
        const expectedHash = sha256Hex(`${parsed.prevHash}|${canonical}`);
        if (parsed.prevHash !== expectedPrev || parsed.entryHash !== expectedHash) {
          chainValid = false;
        }
        expectedPrev = parsed.entryHash;
        entries.push(parsed);
      } catch {
        chainValid = false;
      }
    }
    return { entries, chainValid };
  }

  function appendServerAuditLog(params: {
    action: string;
    targetType: string;
    targetId: string;
    summary: string;
    actorUid: string;
    actorEmail: string;
    ip: string;
  }): ServerAuditEntry {
    const { entries } = readAuditEntries();
    const prevHash = entries.length > 0 ? entries[entries.length - 1].entryHash : 'GENESIS';
    const base = {
      id: `srv-${crypto.randomUUID()}`,
      timestamp: new Date().toISOString(),
      action: params.action.slice(0, 80),
      targetType: params.targetType.slice(0, 40),
      targetId: params.targetId.slice(0, 128),
      summary: params.summary.slice(0, 300),
      actorUid: params.actorUid.slice(0, 128),
      actorEmail: params.actorEmail.slice(0, 160),
      ip: params.ip.slice(0, 64),
      prevHash,
    };
    const canonical = JSON.stringify(base);
    const entryHash = sha256Hex(`${prevHash}|${canonical}`);
    const fullEntry: ServerAuditEntry = { ...base, entryHash };
    fs.appendFileSync(AUDIT_LOG_FILE, `${JSON.stringify(fullEntry)}\n`, 'utf8');
    return fullEntry;
  }

  // Sliding-window rate limiter
  const rateWindowMap = new Map<string, number[]>();
  function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
    const now = Date.now();
    const recent = (rateWindowMap.get(key) || []).filter((t) => now - t < windowMs);
    rateWindowMap.set(key, recent);
    return recent.length >= maxRequests;
  }
  function recordRateLimitHit(key: string, windowMs: number): void {
    const now = Date.now();
    const recent = (rateWindowMap.get(key) || []).filter((t) => now - t < windowMs);
    recent.push(now);
    rateWindowMap.set(key, recent);
  }
  function isRateLimited(key: string, maxRequests: number, windowMs: number): boolean {
    if (checkRateLimit(key, maxRequests, windowMs)) {
      return true;
    }
    recordRateLimitHit(key, windowMs);
    return false;
  }

  const app = express();
  const isProd = process.env.NODE_ENV === 'production';

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '512kb' }));

  // Secure HTTP headers + Content Security Policy + strict CORS
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('X-DNS-Prefetch-Control', 'off');

    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    const scriptSrc = isProd
      ? "script-src 'self' https://apis.google.com https://www.gstatic.com"
      : "script-src 'self' 'unsafe-inline' https://apis.google.com https://www.gstatic.com";

    const csp = [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      scriptSrc,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob: https://*.googleusercontent.com",
      "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com wss://*.firebaseio.com",
      "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com",
      "frame-ancestors 'self' https://aistudio.google.com https://*.aistudio.google.com https://*.google.com",
    ].join('; ');
    res.setHeader('Content-Security-Policy', csp);

    // Strict CORS allowlist (never wildcard '*' on APIs)
    const origin = req.headers.origin;
    if (origin) {
      const host = req.get('host');
      const allowedOrigins = new Set<string>([
        'http://localhost:3000',
        'http://127.0.0.1:3000',
      ]);
      const addValidatedOrigin = (raw?: string) => {
        if (!raw) return;
        const cleaned = raw.trim().replace(/\/+$/, '');
        if (
          /^https:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(cleaned) ||
          /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(cleaned)
        ) {
          allowedOrigins.add(cleaned);
        }
      };
      addValidatedOrigin(process.env.APP_URL);
      addValidatedOrigin(process.env.FRONTEND_URL);
      if (process.env.ALLOWED_ORIGINS) {
        for (const entry of process.env.ALLOWED_ORIGINS.split(',')) {
          addValidatedOrigin(entry);
        }
      }
      if (host) {
        allowedOrigins.add(`https://${host}`);
        allowedOrigins.add(`http://${host}`);
      }

      if (allowedOrigins.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Authorization, Content-Type, X-LT-Client'
        );
        res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
      } else if (req.path.startsWith('/api/')) {
        res.status(403).json({ error: 'Cross-origin request denied.' });
        return;
      }
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  });

  // Require custom header or same-origin on state-changing admin routes (CSRF defense-in-depth)
  function requireAdminCsrfAndRateLimit(
    req: Request,
    res: Response,
    next: NextFunction
  ): void {
    const ip = req.ip || 'unknown';
    if (isRateLimited(`admin-api:${ip}`, 120, 5 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many admin requests. Please slow down.' });
      return;
    }

    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const customHeader = req.headers['x-lt-client'];
      const origin = req.headers.origin;
      const host = req.get('host');
      const sameOrigin =
        origin && host && (origin === `https://${host}` || origin === `http://${host}`);

      if (customHeader !== 'lt-apps-web' && !sameOrigin) {
        res.status(403).json({ error: 'Missing required client verification header.' });
        return;
      }
    }
    next();
  }

  async function requireOwnerAuth(
    req: AuthedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    const ip = req.ip || 'unknown';
    const failKey = `auth-fail:${ip}`;
    const failWindow = 15 * 60 * 1000;
    if (checkRateLimit(failKey, 20, failWindow)) {
      res.status(429).json({
        error: 'Too many failed authentication attempts. Please try again later.',
      });
      return;
    }

    const authHeader = req.headers.authorization || '';
    const match = authHeader.match(/^Bearer\s+([^\s]+)$/i);
    if (!match) {
      recordRateLimitHit(failKey, failWindow);
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const rawToken = match[1];
    const tokenHash = sha256Hex(rawToken);
    const authState = readAuthState();

    if (authState.revokedTokenHashes[tokenHash]) {
      recordRateLimitHit(failKey, failWindow);
      res.status(401).json({ error: 'Session has been logged out or revoked.' });
      return;
    }

    try {
      const decoded = await verifyIdTokenFn(rawToken, CHECK_TOKEN_REVOCATION);
      const minAuthTime = authState.revokedBeforeAuthTime[decoded.uid] || 0;
      if (typeof decoded.auth_time === 'number' && decoded.auth_time < minAuthTime) {
        recordRateLimitHit(failKey, failWindow);
        res.status(401).json({ error: 'Session revoked. Please sign in again.' });
        return;
      }

      if (
        decoded.email_verified !== true ||
        decoded.email?.toLowerCase() !== OWNER_EMAIL
      ) {
        recordRateLimitHit(failKey, failWindow);
        res.status(403).json({ error: 'Owner administrator privileges required.' });
        return;
      }

      req.adminToken = decoded;
      req.rawBearerToken = rawToken;
      next();
    } catch {
      recordRateLimitHit(failKey, failWindow);
      res.status(401).json({ error: 'Invalid, expired, or revoked authentication token.' });
    }
  }

  // Health & runtime check (no secrets or versions exposed)
  app.get('/api/health', (_req, res) => {
    res.json({
      service: 'lt-apps-platform',
      status: 'ok',
      runtime: 'node-express',
      timestamp: new Date().toISOString(),
    });
  });

  // Public verified download counts (integers only)
  app.get('/api/public/download-counts', (req, res) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(`pub-counts:${ip}`, 120, 60 * 1000)) {
      res.status(429).json({ error: 'Rate limit exceeded.' });
      return;
    }
    const store = readAnalyticsStore();
    const totalVerifiedDownloads = Object.values(store.countsByApp).reduce(
      (sum, count) => sum + count,
      0
    );
    res.json({
      countsByApp: store.countsByApp,
      countsByVersion: store.countsByVersion,
      totalVerifiedDownloads,
    });
  });

  app.use('/api/admin', requireAdminCsrfAndRateLimit);

  // Owner-only: verify session role on server
  app.get('/api/admin/verify', requireOwnerAuth, (req: AuthedRequest, res) => {
    res.json({
      authorized: true,
      uid: req.adminToken?.uid,
      email: req.adminToken?.email,
    });
  });

  // Owner-only: secure logout (immediately revokes active Bearer token)
  app.post('/api/admin/logout', requireOwnerAuth, (req: AuthedRequest, res) => {
    if (req.rawBearerToken) {
      const state = readAuthState();
      state.revokedTokenHashes[sha256Hex(req.rawBearerToken)] = Date.now();
      writeAuthState(state);
    }
    if (req.adminToken) {
      appendServerAuditLog({
        action: 'OWNER_LOGOUT',
        targetType: 'session',
        targetId: req.adminToken.uid,
        summary: 'Owner signed out and invalidated current API session token',
        actorUid: req.adminToken.uid,
        actorEmail: req.adminToken.email || OWNER_EMAIL,
        ip: req.ip || 'unknown',
      });
    }
    res.json({ loggedOut: true });
  });

  // Owner-only: revoke all active sessions issued prior to now
  app.post('/api/admin/revoke-sessions', requireOwnerAuth, async (req: AuthedRequest, res) => {
    const uid = req.adminToken!.uid;
    const state = readAuthState();
    state.revokedBeforeAuthTime[uid] = Math.floor(Date.now() / 1000) + 1;
    if (req.rawBearerToken) {
      state.revokedTokenHashes[sha256Hex(req.rawBearerToken)] = Date.now();
    }
    writeAuthState(state);

    // Best-effort Firebase Auth refresh token revocation (no-op if Starter Tier IAM lacks auth admin)
    let firebaseRevoked = false;
    try {
      await adminAuth.revokeRefreshTokens(uid);
      firebaseRevoked = true;
    } catch {
      firebaseRevoked = false;
    }

    appendServerAuditLog({
      action: 'OWNER_SESSIONS_REVOKED',
      targetType: 'session',
      targetId: uid,
      summary: 'Owner revoked all prior Admin Console API sessions',
      actorUid: uid,
      actorEmail: req.adminToken!.email || OWNER_EMAIL,
      ip: req.ip || 'unknown',
    });

    res.json({ revoked: true, firebaseRefreshTokensRevoked: firebaseRevoked });
  });

  // Owner-only: trusted server-side audit log read & append
  app.get('/api/admin/audit-logs', requireOwnerAuth, (_req, res) => {
    const { entries, chainValid } = readAuditEntries();
    res.json({
      chainValid,
      entries: [...entries].reverse().slice(0, 150),
    });
  });

  app.post('/api/admin/audit', requireOwnerAuth, (req: AuthedRequest, res) => {
    if (hasDangerousKeys(req.body)) {
      res.status(400).json({ error: 'Invalid audit payload.' });
      return;
    }
    const { action, targetType, targetId, summary } = (req.body || {}) as Record<
      string,
      unknown
    >;
    if (
      typeof action !== 'string' ||
      action.trim().length < 2 ||
      typeof targetType !== 'string' ||
      targetType.trim().length < 2 ||
      typeof targetId !== 'string' ||
      !SAFE_ID_REGEX.test(targetId) ||
      typeof summary !== 'string' ||
      summary.trim().length < 3
    ) {
      res.status(400).json({ error: 'Invalid audit log fields.' });
      return;
    }

    const entry = appendServerAuditLog({
      action: action.trim(),
      targetType: targetType.trim(),
      targetId: targetId.trim(),
      summary: summary.trim(),
      actorUid: req.adminToken!.uid,
      actorEmail: req.adminToken!.email || OWNER_EMAIL,
      ip: req.ip || 'unknown',
    });
    res.status(201).json({ recorded: true, id: entry.id });
  });

  // Owner-only: server storage & verified download metrics
  app.get('/api/admin/storage-stats', requireOwnerAuth, (_req, res) => {
    const apkFiles = fs.readdirSync(APK_STORAGE_DIR);
    const mediaFiles = fs.readdirSync(MEDIA_STORAGE_DIR);

    let totalApkBytes = 0;
    for (const file of apkFiles) {
      const p = resolveSafePath(APK_STORAGE_DIR, file);
      if (p) totalApkBytes += fs.statSync(p).size;
    }

    let totalMediaBytes = 0;
    for (const file of mediaFiles) {
      const p = resolveSafePath(MEDIA_STORAGE_DIR, file);
      if (p) totalMediaBytes += fs.statSync(p).size;
    }

    const analytics = readAnalyticsStore();
    const totalVerifiedDownloads = Object.values(analytics.countsByApp).reduce(
      (sum, n) => sum + n,
      0
    );

    res.json({
      apkFileCount: apkFiles.length,
      mediaFileCount: mediaFiles.length,
      totalApkBytes,
      totalMediaBytes,
      totalVerifiedDownloads,
      countsByApp: analytics.countsByApp,
      countsByVersion: analytics.countsByVersion,
    });
  });

  const apkUpload = multer({
    dest: TMP_UPLOAD_DIR,
    limits: { fileSize: MAX_APK_BYTES, files: 1 },
  });

  const mediaUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_MEDIA_BYTES, files: 1 },
  });

  // Owner-only: upload and inspect Android APK file
  app.post(
    '/api/admin/upload-apk',
    requireOwnerAuth,
    (req, res, next) => {
      if (isRateLimited(`upload:${req.ip || 'unknown'}`, 30, 15 * 60 * 1000)) {
        res.status(429).json({ error: 'Upload rate limit reached. Try again later.' });
        return;
      }
      next();
    },
    apkUpload.single('apk'),
    async (req: AuthedRequest, res) => {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'No APK file provided.' });
        return;
      }

      try {
        const origName = file.originalname || 'app.apk';
        if (!origName.toLowerCase().endsWith('.apk')) {
          res.status(400).json({
            error: 'Invalid file type. Only Android .apk packages are accepted.',
          });
          return;
        }

        const inspection = await inspectApkFile(file.path);
        if (!inspection.validZipArchive || !inspection.hasAndroidManifest) {
          res.status(400).json({
            error:
              'File failed APK archive validation (missing valid ZIP header or AndroidManifest.xml).',
          });
          return;
        }

        const storageId = `apk-${crypto.randomUUID()}`;
        const destPath = resolveSafePath(APK_STORAGE_DIR, `${storageId}.apk`);
        if (!destPath) {
          res.status(400).json({ error: 'Invalid storage path.' });
          return;
        }

        await fs.promises.rename(file.path, destPath);

        const safeOrigName = origName
          .replace(/[^a-zA-Z0-9._-]/g, '_')
          .slice(0, 120);

        appendServerAuditLog({
          action: 'APK_UPLOADED',
          targetType: 'apk',
          targetId: storageId,
          summary: `Uploaded ${safeOrigName} (${inspection.sizeBytes} bytes, SHA-256 ${inspection.sha256.slice(
            0,
            12
          )}...${
            inspection.manifest.packageName
              ? `, pkg ${inspection.manifest.packageName}`
              : ''
          })`,
          actorUid: req.adminToken!.uid,
          actorEmail: req.adminToken!.email || OWNER_EMAIL,
          ip: req.ip || 'unknown',
        });

        res.json({
          storageId,
          originalFileName: safeOrigName,
          sizeBytes: inspection.sizeBytes,
          sha256: inspection.sha256,
          validZipArchive: inspection.validZipArchive,
          hasAndroidManifest: inspection.hasAndroidManifest,
          hasDexCode: inspection.hasDexCode,
          hasSigningMeta: inspection.hasSigningMeta,
          entryCount: inspection.entryCount,
          manifest: inspection.manifest,
        });
      } catch {
        res.status(500).json({ error: 'Failed to store and inspect APK file.' });
      } finally {
        if (file.path && fs.existsSync(file.path)) {
          fs.promises.unlink(file.path).catch(() => {});
        }
      }
    }
  );

  // Owner-only: delete obsolete APK binary
  app.delete(
    '/api/admin/apk/:storageId',
    requireOwnerAuth,
    async (req: AuthedRequest, res) => {
      const storageId = String(req.params.storageId || '');
      if (!SAFE_ID_REGEX.test(storageId)) {
        res.status(400).json({ error: 'Invalid storage ID.' });
        return;
      }
      const targetPath = resolveSafePath(APK_STORAGE_DIR, `${storageId}.apk`);
      if (!targetPath || !fs.existsSync(targetPath)) {
        res.status(404).json({ error: 'APK file not found.' });
        return;
      }
      await fs.promises.unlink(targetPath);

      appendServerAuditLog({
        action: 'APK_BINARY_DELETED',
        targetType: 'apk',
        targetId: storageId,
        summary: `Deleted APK binary ${storageId}.apk from server storage`,
        actorUid: req.adminToken!.uid,
        actorEmail: req.adminToken!.email || OWNER_EMAIL,
        ip: req.ip || 'unknown',
      });

      res.json({ deleted: true });
    }
  );

  // Owner-only: upload app icon, cover image, or screenshot
  app.post(
    '/api/admin/upload-media',
    requireOwnerAuth,
    (req, res, next) => {
      if (isRateLimited(`upload:${req.ip || 'unknown'}`, 30, 15 * 60 * 1000)) {
        res.status(429).json({ error: 'Upload rate limit reached.' });
        return;
      }
      next();
    },
    mediaUpload.single('image'),
    async (req: AuthedRequest, res) => {
      const file = req.file;
      if (!file || !file.buffer) {
        res.status(400).json({ error: 'No image file provided.' });
        return;
      }

      const ext = detectImageExtension(file.buffer);
      if (!ext) {
        res.status(400).json({
          error: 'Invalid image format. Only PNG, JPEG, and WebP files are accepted.',
        });
        return;
      }

      const fileName = `media-${crypto.randomUUID()}.${ext}`;
      const destPath = resolveSafePath(MEDIA_STORAGE_DIR, fileName);
      if (!destPath) {
        res.status(400).json({ error: 'Invalid media destination.' });
        return;
      }

      await fs.promises.writeFile(destPath, file.buffer);
      appendServerAuditLog({
        action: 'MEDIA_UPLOADED',
        targetType: 'media',
        targetId: fileName,
        summary: `Uploaded verified ${ext.toUpperCase()} asset (${file.buffer.length} bytes)`,
        actorUid: req.adminToken!.uid,
        actorEmail: req.adminToken!.email || OWNER_EMAIL,
        ip: req.ip || 'unknown',
      });

      res.json({
        fileName,
        url: `/api/media/${fileName}`,
        sizeBytes: file.buffer.length,
        mimeType:
          ext === 'png'
            ? 'image/png'
            : ext === 'webp'
            ? 'image/webp'
            : 'image/jpeg',
      });
    }
  );

  // Public safe media serving (explicit content type & nosniff)
  app.get('/api/media/:filename', (req, res) => {
    const filename = String(req.params.filename || '');
    if (!SAFE_MEDIA_FILENAME_REGEX.test(filename)) {
      res.status(400).json({ error: 'Invalid media filename.' });
      return;
    }
    const filePath = resolveSafePath(MEDIA_STORAGE_DIR, filename);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Media asset not found.' });
      return;
    }
    const ext = path.extname(filename).toLowerCase();
    const contentType =
      ext === '.png'
        ? 'image/png'
        : ext === '.webp'
        ? 'image/webp'
        : 'image/jpeg';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(filePath);
  });

  // Owner-only: delete uploaded media asset
  app.delete(
    '/api/admin/media/:filename',
    requireOwnerAuth,
    async (req: AuthedRequest, res) => {
      const filename = String(req.params.filename || '');
      if (!SAFE_MEDIA_FILENAME_REGEX.test(filename)) {
        res.status(400).json({ error: 'Invalid media filename.' });
        return;
      }
      const filePath = resolveSafePath(MEDIA_STORAGE_DIR, filename);
      if (!filePath || !fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Media file not found.' });
        return;
      }
      await fs.promises.unlink(filePath);

      appendServerAuditLog({
        action: 'MEDIA_DELETED',
        targetType: 'media',
        targetId: filename,
        summary: `Deleted media asset ${filename}`,
        actorUid: req.adminToken!.uid,
        actorEmail: req.adminToken!.email || OWNER_EMAIL,
        ip: req.ip || 'unknown',
      });

      res.json({ deleted: true });
    }
  );

  // Owner-only: validate JSON backup bundle (non-destructive dry-run)
  app.post('/api/admin/backup/validate', requireOwnerAuth, (req: AuthedRequest, res) => {
    if (hasDangerousKeys(req.body)) {
      res.status(400).json({ error: 'Backup contains disallowed object keys.' });
      return;
    }

    const bundle = req.body as Record<string, unknown>;
    const errors: string[] = [];

    if (!bundle || typeof bundle !== 'object' || Array.isArray(bundle)) {
      res.status(400).json({ error: 'Backup root must be a JSON object.' });
      return;
    }
    if (bundle.platform !== 'LT APPS') {
      errors.push('Missing or invalid platform identifier (expected "LT APPS").');
    }
    if (typeof bundle.exportedAt !== 'string' || Number.isNaN(Date.parse(bundle.exportedAt))) {
      errors.push('Missing or invalid exportedAt timestamp.');
    }

    const appsArr = Array.isArray(bundle.apps) ? bundle.apps : null;
    const catsArr = Array.isArray(bundle.categories) ? bundle.categories : null;
    const annArr = Array.isArray(bundle.announcements) ? bundle.announcements : null;

    if (!appsArr) errors.push('Backup "apps" must be an array.');
    if (!catsArr) errors.push('Backup "categories" must be an array.');
    if (!annArr) errors.push('Backup "announcements" must be an array.');

    const validApps: { id: string; title: string; slug: string; status: string }[] = [];
    if (appsArr) {
      if (appsArr.length > 200) {
        errors.push('Backup exceeds maximum supported app count (200).');
      }
      for (const item of appsArr.slice(0, 200)) {
        if (!item || typeof item !== 'object') {
          errors.push('Encountered non-object app entry.');
          continue;
        }
        const r = item as Record<string, unknown>;
        if (typeof r.id !== 'string' || !SAFE_ID_REGEX.test(r.id)) {
          errors.push(`Invalid app id: ${String(r.id || 'missing')}`);
          continue;
        }
        if (typeof r.title !== 'string' || r.title.length < 2 || r.title.length > 100) {
          errors.push(`Invalid title on app ${r.id}`);
          continue;
        }
        if (typeof r.slug !== 'string' || !SAFE_SLUG_REGEX.test(r.slug)) {
          errors.push(`Invalid slug on app ${r.id}`);
          continue;
        }
        if (
          typeof r.packageName === 'string' &&
          r.packageName.length > 0 &&
          !SAFE_PACKAGE_REGEX.test(r.packageName)
        ) {
          errors.push(`Invalid packageName on app ${r.id}`);
          continue;
        }
        validApps.push({
          id: r.id,
          title: r.title,
          slug: r.slug,
          status: typeof r.status === 'string' ? r.status : 'draft',
        });
      }
    }

    const digest = sha256Hex(JSON.stringify(bundle));
    appendServerAuditLog({
      action: 'BACKUP_VALIDATED',
      targetType: 'backup',
      targetId: digest.slice(0, 16),
      summary: `Dry-run validated backup (${validApps.length} valid apps, ${errors.length} validation issues)`,
      actorUid: req.adminToken!.uid,
      actorEmail: req.adminToken!.email || OWNER_EMAIL,
      ip: req.ip || 'unknown',
    });

    res.json({
      valid: errors.length === 0,
      errors,
      sha256: digest,
      counts: {
        apps: validApps.length,
        categories: catsArr ? catsArr.length : 0,
        announcements: annArr ? annArr.length : 0,
      },
      previewApps: validApps,
    });
  });

  // Owner-only: store private backup snapshot in server storage
  app.post('/api/admin/backup/snapshot', requireOwnerAuth, async (req: AuthedRequest, res) => {
    if (hasDangerousKeys(req.body)) {
      res.status(400).json({ error: 'Invalid backup payload.' });
      return;
    }
    const bundle = req.body as Record<string, unknown>;
    if (!bundle || bundle.platform !== 'LT APPS' || !Array.isArray(bundle.apps)) {
      res.status(400).json({ error: 'Invalid LT APPS backup bundle.' });
      return;
    }

    const fileId = `backup-${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto
      .randomBytes(4)
      .toString('hex')}.json`;
    const dest = resolveSafePath(BACKUP_STORAGE_DIR, fileId);
    if (!dest) {
      res.status(400).json({ error: 'Invalid backup destination.' });
      return;
    }

    const serialized = JSON.stringify(bundle, null, 2);
    const digest = sha256Hex(serialized);
    await fs.promises.writeFile(dest, serialized, 'utf8');

    appendServerAuditLog({
      action: 'BACKUP_SNAPSHOT_SAVED',
      targetType: 'backup',
      targetId: fileId,
      summary: `Saved private server backup snapshot ${fileId} (SHA-256 ${digest.slice(0, 12)}...)`,
      actorUid: req.adminToken!.uid,
      actorEmail: req.adminToken!.email || OWNER_EMAIL,
      ip: req.ip || 'unknown',
    });

    res.status(201).json({
      fileName: fileId,
      sha256: digest,
      sizeBytes: Buffer.byteLength(serialized, 'utf8'),
    });
  });

  // Controlled APK Download Endpoint (enforces published status + streams verified binary)
  app.get('/api/apps/:appId/download', async (req, res) => {
    const appId = String(req.params.appId || '');
    const versionIdParam =
      typeof req.query.versionId === 'string' ? req.query.versionId : '';

    if (!SAFE_ID_REGEX.test(appId)) {
      res.status(400).json({ error: 'Invalid application identifier.' });
      return;
    }
    if (versionIdParam && !SAFE_ID_REGEX.test(versionIdParam)) {
      res.status(400).json({ error: 'Invalid version identifier.' });
      return;
    }

    const clientIp = req.ip || 'unknown';
    if (isRateLimited(`dl:${clientIp}:${appId}`, 15, 10 * 60 * 1000)) {
      res.status(429).json({
        error: 'Download rate limit reached. Please wait a few minutes before retrying.',
      });
      return;
    }

    let isOwnerPreview = false;
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.match(/^Bearer\s+([^\s]+)$/i);
    if (bearer) {
      const tokenHash = sha256Hex(bearer[1]);
      const authState = readAuthState();
      if (!authState.revokedTokenHashes[tokenHash]) {
        try {
          const decoded = await verifyIdTokenFn(bearer[1], CHECK_TOKEN_REVOCATION);
          const minAuthTime = authState.revokedBeforeAuthTime[decoded.uid] || 0;
          if (
            (typeof decoded.auth_time !== 'number' || decoded.auth_time >= minAuthTime) &&
            decoded.email_verified === true &&
            decoded.email?.toLowerCase() === OWNER_EMAIL
          ) {
            isOwnerPreview = true;
          }
        } catch {
          isOwnerPreview = false;
        }
      }
    }

    const appData = await fetchDocFn('apps', appId);
    if (!appData && !isOwnerPreview) {
      res.status(403).json({
        error: 'Application is unavailable or not published for public download.',
      });
      return;
    }

    if (appData && appData.status !== 'published' && !isOwnerPreview) {
      res.status(403).json({ error: 'Draft or archived APKs cannot be downloaded.' });
      return;
    }

    const targetVersionId =
      versionIdParam ||
      (typeof appData?.activeVersionId === 'string' ? appData.activeVersionId : '');

    let apkStorageId =
      typeof appData?.apkStorageId === 'string' ? appData.apkStorageId : '';
    let versionName =
      typeof appData?.currentVersionName === 'string'
        ? appData.currentVersionName
        : '1.0.0';

    if (targetVersionId) {
      const versionData = await fetchDocFn('app_versions', targetVersionId);
      if (!versionData && !isOwnerPreview) {
        res.status(403).json({ error: 'Requested APK version is not publicly available.' });
        return;
      }
      if (versionData) {
        if (versionData.appId !== appId) {
          res.status(400).json({ error: 'Version does not belong to this application.' });
          return;
        }
        const vStatus = String(versionData.status || '');
        const allowedPublic =
          vStatus === 'active' ||
          (vStatus === 'archived' && Boolean(appData?.showPreviousVersions));
        if (!allowedPublic && !isOwnerPreview) {
          res.status(403).json({ error: 'This APK version is disabled or unpublished.' });
          return;
        }
        if (typeof versionData.apkStorageId === 'string') {
          apkStorageId = versionData.apkStorageId;
        }
        if (typeof versionData.versionName === 'string') {
          versionName = versionData.versionName;
        }
      }
    }

    if (!apkStorageId || !SAFE_ID_REGEX.test(apkStorageId)) {
      res.status(404).json({ error: 'No APK binary attached to this release.' });
      return;
    }

    const apkPath = resolveSafePath(APK_STORAGE_DIR, `${apkStorageId}.apk`);
    if (!apkPath || !fs.existsSync(apkPath)) {
      res.status(404).json({ error: 'APK binary missing from server storage.' });
      return;
    }

    const slug =
      typeof appData?.slug === 'string'
        ? appData.slug.replace(/[^a-z0-9-]/g, '')
        : appId;
    const safeVersion = versionName.replace(/[^a-zA-Z0-9._-]/g, '');
    const downloadFileName = `${slug || 'lt-app'}-v${safeVersion || '1.0'}.apk`;
    const stat = await fs.promises.stat(apkPath);

    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${downloadFileName}"`
    );
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('Cache-Control', 'no-store');

    let streamCompleted = false;
    const stream = fs.createReadStream(apkPath);

    stream.on('end', () => {
      streamCompleted = true;
    });

    res.on('finish', () => {
      if (streamCompleted && res.statusCode === 200 && !isOwnerPreview) {
        recordVerifiedDownload(appId, targetVersionId || undefined);
      }
    });

    stream.on('error', () => {
      if (!res.headersSent) {
        res.status(500).json({ error: 'Error streaming APK file.' });
      }
    });

    stream.pipe(res);
  });

  // SEO: robots.txt
  app.get('/robots.txt', (req, res) => {
    const baseUrl =
      process.env.APP_URL || `${req.protocol}://${req.get('host') || 'localhost:3000'}`;
    res.type('text/plain').send(
      [
        'User-agent: *',
        'Allow: /',
        'Disallow: /admin',
        'Disallow: /api/admin/',
        `Sitemap: ${baseUrl.replace(/\/$/, '')}/sitemap.xml`,
      ].join('\n')
    );
  });

  // SEO: dynamic XML-escaped sitemap.xml
  app.get('/sitemap.xml', async (req, res) => {
    const baseUrl = (
      process.env.APP_URL || `${req.protocol}://${req.get('host') || 'localhost:3000'}`
    ).replace(/\/$/, '');
    const staticRoutes = ['/', '/apps', '/about', '/contact', '/privacy', '/terms'];
    const publishedApps = await fetchPublishedFn();

    const urls = [
      ...staticRoutes.map(
        (route) => `<url><loc>${escapeXml(`${baseUrl}${route}`)}</loc></url>`
      ),
      ...publishedApps
        .filter((item) => SAFE_SLUG_REGEX.test(item.slug))
        .map((appItem) => {
          const loc = escapeXml(`${baseUrl}/apps/${encodeURIComponent(appItem.slug)}`);
          const lastmod =
            appItem.updatedAt && /^\d{4}-\d{2}-\d{2}/.test(appItem.updatedAt)
              ? `<lastmod>${escapeXml(appItem.updatedAt.split('T')[0])}</lastmod>`
              : '';
          return `<url><loc>${loc}</loc>${lastmod}</url>`;
        }),
    ];

    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join(
      '\n'
    )}\n</urlset>`;
    res.type('application/xml').send(xml);
  });

  if (!options.disableVite) {
    if (!isProd) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          hmr: process.env.DISABLE_HMR !== 'true',
        },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(__dirname, 'dist');
      app.use(express.static(distDir, { index: false }));

      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api/')) {
          return next();
        }
        const indexPath = path.join(distDir, 'index.html');
        if (fs.existsSync(indexPath)) {
          res.sendFile(indexPath);
        } else {
          res.status(404).send('Build output not found. Run npm run build first.');
        }
      });
    }
  }

  // Global safe error handler: never expose stack traces or file paths
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'Uploaded file exceeds maximum allowed size.' });
        return;
      }
      res.status(400).json({ error: 'Invalid file upload request.' });
      return;
    }
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Malformed JSON request body.' });
      return;
    }
    if (!res.headersSent) {
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  });

  return app;
}

const isEntrypoint =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === __filename;

if (isEntrypoint) {
  const port = Number(process.env.PORT) || 3000;
  createLtAppsApp()
    .then((app) => {
      app.listen(port, '0.0.0.0', () => {
        console.log(`LT APPS platform server listening on http://0.0.0.0:${port}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start LT APPS server:', err);
      process.exit(1);
    });
}
