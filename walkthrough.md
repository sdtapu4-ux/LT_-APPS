# Security Summary

**Reviewed Files**: 14 (`server.ts`, `server/apkInspector.ts`, `firestore.rules`, `storage.rules`, `.gitignore`, `.env.example`, `src/context/AuthContext.tsx`, `src/lib/activityLog.ts`, `src/components/StudioMedia.tsx`, `src/components/admin/AdminHelpers.tsx`, `src/components/admin/AppEditorModal.tsx`, `src/components/admin/VersionsManager.tsx`, `src/components/admin/AdminSubViews.tsx`, `src/components/admin/AdminConsole.tsx`)
**Issues Resolved**: 11

### Issues Resolved

| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Rate-Limiter Lockout Bug | `server.ts` | 482 | Every valid authenticated owner request incremented the `auth-fail` counter, risking owner lockout after 20 admin calls in 15 minutes. | Medium | Fixed | Separated `checkRateLimit` from `recordRateLimitHit` so `auth-fail` increments only on missing, invalid, revoked, unverified, or non-owner tokens. |
| Session Revocation | `server.ts`, `src/context/AuthContext.tsx` | 571, 118 | Signing out only cleared client Firebase state; an active Bearer token remained valid until expiry on the Express API. | High | Fixed | Added `POST /api/admin/logout` (token-hash revocation list) and `POST /api/admin/revoke-sessions` (`auth_time` cutoff + best-effort Firebase refresh-token revocation) persisted in `storage/auth_state.json`. |
| Missing Security Headers & CORS | `server.ts` | 383 | Express responses lacked Content Security Policy, HSTS, `X-Content-Type-Options: nosniff`, `Permissions-Policy`, and explicit CORS origin allowlisting on `/api/*`. | Medium | Fixed | Added security headers (scoped CSP without `'unsafe-inline'` in production scripts, `frame-ancestors` for AI Studio preview, `same-origin-allow-popups` for Google Sign-In) and strict origin allowlist returning `403` for untrusted API origins. |
| CSRF Defense on Admin APIs | `server.ts`, `src/components/admin/*` | 451 | State-changing `/api/admin/*` routes did not require a custom anti-CSRF client header or same-origin check. | Medium | Fixed | Added `requireAdminCsrfAndRateLimit` requiring `X-LT-Client: lt-apps-web` or matching same-origin `Origin` on `POST`/`PUT`/`PATCH`/`DELETE` requests, plus sliding-window admin and upload rate limits. |
| Untested APK Manifest Parsing | `server/apkInspector.ts` | 52 | APK inspection checked ZIP central directory headers but did not extract package/version/SDK fields from binary `AndroidManifest.xml`. | Low | Fixed | Implemented a bounded, read-only binary AXML parser (`parseBinaryAndroidManifest`) with ZIP-bomb size caps (`2 MB` compressed / `4 MB` uncompressed) to extract `packageName`, `versionName`, `versionCode`, `minSdkVersion`, and `targetSdkVersion` without executing APKs. |
| Missing Server Audit Hash Chain | `server.ts`, `src/lib/activityLog.ts` | 291, 6 | Administrative audit entries lived only in Firestore `admin_activity` without a server-side tamper-evident log. | Medium | Fixed | Added append-only SHA-256 hash-chained `storage/audit_log.ndjson`, `GET /api/admin/audit-logs` chain verification (`chainValid`), and `POST /api/admin/audit` dual-writes from `logAdminActivity`. |
| Prototype Pollution & Backup Safety | `server.ts`, `src/components/admin/AdminSubViews.tsx` | 94, 947 | Backup restore lacked a server-side schema dry-run, dangerous-key rejection, and private snapshot persistence. | Medium | Fixed | Added `hasDangerousKeys` recursion blocking `__proto__`, `constructor`, and `prototype`; added `POST /api/admin/backup/validate` dry-run, `POST /api/admin/backup/snapshot`, and non-destructive draft-only restore in the console. |
| Publishing Confirmation & Duplicates | `src/components/admin/AppEditorModal.tsx`, `VersionsManager.tsx`, `AdminConsole.tsx` | 396, 129, 455 | Quick publishing and editor/version saves lacked a pre-publish confirmation dialog and duplicate package-name/slug collision checks. | Medium | Fixed | Added duplicate `packageName` and `slug` validation, APK manifest package-mismatch warnings, and explicit confirmation modals displaying package name, version, and SHA-256 checksum prior to publishing. |
| Firestore Rules Bounds & Immutability | `firestore.rules` | 64, 105, 192, 384 | `apkSizeBytes`, `currentVersionCode`, multi-element arrays, `admin_activity.actorEmail`, `inquiries.subject`/`company`, and external URLs had looser validation bounds. | Medium | Fixed | Enforced upper bounds (`apkSizeBytes <= 160000000`, `currentVersionCode <= 2147483647`), `actorEmail == request.auth.token.email`, immutable `subject`/`company` on inquiry updates, and strict `https?://` check on `site_config` social/web URLs. |
| Hardened Firebase Storage Rules | `storage.rules`, `firebase.json` | 1 | Repository lacked a `firebase.json` rules mapping and `storage.rules` needed immutable create-only protections against overwrite, `appId` validation, and backup filename/size checks. | High | Needs Follow-Up | Added `firebase.json` mapping and tightened `storage.rules` (`allow update: if false` on `/apks/`, `/media/`, `/backups/`; `isValidId(appId)`; per-app `/media/{appId}/{fileName}` screenshots; non-zero backup JSON validation). Deploy manually after review. |
| Unsafe Media URLs & XML Escaping | `src/components/StudioMedia.tsx`, `server.ts` | 1, 77 | `StudioMedia` did not filter non-HTTP/local media schemes, and `/sitemap.xml` interpolated `slug` and `updatedAt` without XML escaping. | Low | Fixed | Added `isSafeMediaUrl` scheme filtering on `StudioMedia` and `escapeXml` + strict slug validation in `/sitemap.xml`. |

### Safeguards Verified

| Area | File | How It's Protected |
|---|---|---|
| Owner Authentication | `server.ts` | Verifies Firebase ID tokens via `adminAuth.verifyIdToken`, checks `email_verified === true` and exact match with `sdtapu95@gmail.com` (`LT_OWNER_EMAIL`), and rejects logged-out or pre-revocation tokens. |
| APK & Media File Handling | `server/apkInspector.ts`, `server.ts` | Confines filenames with strict regex + `resolveSafePath`, checks `.apk` extension + ZIP EOCD + `AndroidManifest.xml`, validates PNG/JPEG/WebP magic bytes, never executes uploads, and serves APKs only for `published` apps (or verified owner preview). |
| Repo & Client Secrets | `.gitignore`, `.env.example`, `src/` | Excludes `storage/` and draft rules in `.gitignore`, uses zero `dangerouslySetInnerHTML`/`eval`/hardcoded secrets in `src/`, and keeps Admin SDK verification strictly server-side. |
| Dependency Security | `package.json`, `bun.lock` | `bun audit` checked 499 packages with 0 known vulnerabilities reported. |

---

## PoC Verification

### 1. Post-Logout & Session Revocation Replay Prevention

#### Summary
| Field | Value |
|---|---|
| Issue Type | Stale Bearer Token Reuse After Sign-Out |
| Impact | High |
| Affected File | `server.ts:477-528`, `server.ts:571-621` |
| Test Scenario | Replaying `Authorization: Bearer owner-token-1` to `GET /api/admin/verify` after `POST /api/admin/logout`, and replaying older `auth_time` token after `POST /api/admin/revoke-sessions`. |

#### How It Was Fixed
`POST /api/admin/logout` records the SHA-256 digest of the presented token in `storage/auth_state.json`, and `POST /api/admin/revoke-sessions` sets a per-UID `revokedBeforeAuthTime` cutoff timestamp. `requireOwnerAuth` checks both before accepting any admin API request.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /api/admin/logout` runs with `owner-token-1` | Token hash stored in `auth_state.json` |
| 2 | Subsequent `GET /api/admin/verify` hits `server.ts:501` | `authState.revokedTokenHashes[tokenHash]` matches |
| 3 | Response returned immediately at `server.ts:503` | **`401 Unauthorized` (Blocked)** |
| 4 | `POST /api/admin/revoke-sessions` sets `revokedBeforeAuthTime[uid]`; older token hits `server.ts:509` | `decoded.auth_time < minAuthTime` triggers **`401 Unauthorized` (Blocked)** |

#### Conclusion
**Fix Verified** - Automated test #8 in `tests/security.test.ts` verified that logged-out tokens and older sessions are immediately rejected on the Express API while newer sessions continue working.

---

### 2. Draft APK Download Isolation & Spoofed Upload Rejection

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unauthorized Access to Unpublished Binaries & File Validation Bypass |
| Impact | High |
| Affected File | `server.ts:723-755`, `server.ts:843-856`, `server.ts:1082-1177` |
| Test Scenario | Uploading executable `MZ` bytes as `.apk` and `.png`, uploading ZIP without `AndroidManifest.xml`, and requesting `GET /api/apps/draft-app/download` without owner credentials. |

#### How It Was Fixed
`upload-apk` delegates to read-only `inspectApkFile`, rejecting missing ZIP structures or missing `AndroidManifest.xml`; `upload-media` inspects raw buffer magic bytes; `/api/apps/:appId/download` verifies parent app `status === 'published'` from Firestore before streaming.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `fake.apk` / manifest-less ZIP sent to `/api/admin/upload-apk` | `inspectApkFile` returns `validZipArchive: false` or `hasAndroidManifest: false` -> **`400 Bad Request`** |
| 2 | `MZ` payload disguised as `.png` sent to `/api/admin/upload-media` | `detectImageExtension` returns `null` -> **`400 Bad Request`** |
| 3 | Unauthenticated `GET /api/apps/draft-app/download` checks Firestore doc at `server.ts:1135` | `appData.status !== 'published' && !isOwnerPreview` -> **`403 Forbidden`** |

#### Conclusion
**Fix Verified** - Automated tests #3, #4, and #5 in `tests/security.test.ts` confirmed fake binaries are rejected at upload, AXML metadata is safely parsed from real ZIP entries, and draft APKs return `403`.

---

### 3. Path Traversal, Prototype Pollution & Audit Chain Tampering

#### Summary
| Field | Value |
|---|---|
| Issue Type | Path Escape, Unsafe Object Keys, and Unverified Audit Log Mutation |
| Impact | Medium |
| Affected File | `server.ts:86-109`, `server.ts:291-334`, `server.ts:891-901`, `server.ts:947-951` |
| Test Scenario | `GET /api/media/..%2Fanalytics.json`, `DELETE /api/admin/apk/..%2Fanalytics`, `{"__proto__": ...}` sent to `/api/admin/backup/validate`, and manual byte modification of `audit_log.ndjson`. |

#### How It Was Fixed
Route parameters pass strict ID/filename regexes and `resolveSafePath` confinement checks; JSON bodies on audit/backup routes are scanned recursively by `hasDangerousKeys`; and each server audit entry hashes `prevHash|canonicalEntry` so any mutation breaks verification.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `..%2Fanalytics.json` checked by `SAFE_MEDIA_FILENAME_REGEX` at `server.ts:893` | Regex fails -> **`400 Bad Request`** |
| 2 | Backup JSON with `__proto__` checked by `hasDangerousKeys` at `server.ts:948` | Rejected -> **`400 Bad Request`** |
| 3 | Modified byte in `audit_log.ndjson` checked by `readAuditEntries()` at `server.ts:310-325` | `computedHash !== entry.entryHash` -> **`chainValid: false`** |

#### Conclusion
**Fix Verified** - Automated tests #4, #6, and #7 in `tests/security.test.ts` verified path confinement, prototype-pollution rejection, and audit tamper detection.

---

## Verification Report (Honest Status)

### Passed Automated & Live Checks
- **Dependency Audit**: `bun audit` — `No vulnerabilities found (checked 499 packages)`.
- **Firestore Rules Static Lint & Deployment**: `npx eslint firestore.rules` passed (exit code `0`) and deployed via `fax.DeployRules`.
- **Live Firestore Public Read & Unauthorized Write Denial Probes** (`gen-lang-client-0741231968` / `ai-studio-85e656b5-30ee-4e69-a02f-631f7032ead3`):
  - Public filtered queries on published `apps`, enabled `categories`, and published `announcements`: `200 OK`.
  - Unauthenticated unfiltered `list` on `apps`, `categories`, `admins`, `inquiries`, `admin_activity`, and `app_versions`: `403 PERMISSION_DENIED`.
  - Unauthenticated `create`/`update` attempts on `apps`, `admins`, `admin_activity`, and `site_config/public`: `403 PERMISSION_DENIED` (zero production data altered).
- **APK Inspector Live Smoke Check**: Verified `inspectApkFile` against existing uploaded binary `storage/apks/apk-9ce49acc-bd63-43f6-9b09-f24b0618adbb.apk` (extracted `com.lt.agi`, `versionName: "1.0"`, `versionCode: 1`, `minSdkVersion: 24`, `targetSdkVersion: 36`, SHA-256 verified, 239 entries). Existing APK and `storage/analytics.json` preserved untouched.
- **Automated Security Test Suite**: `npx tsx --test tests/security.test.ts` — **12/12 passed** (auth, owner gate, non-owner/unverified publishing API denial, logout/session revocation, CSRF/CORS, APK ZIP/AXML parsing, media magic-byte checks, path traversal, draft download isolation, prototype pollution, hash-chained audit tamper detection, XML escaping, `firestore.rules`/`storage.rules` policy assertions, and rate limiting).
- **TypeScript & Production Build**: `compile_applet` (`vite build`) and `lint_applet` (`tsc --noEmit`) both passed with zero errors.
- **Live Server Verification (`http://localhost:3000`)**: Confirmed `/api/health` (`200`), `/api/admin/verify` (`401` unauthenticated), `/api/admin/audit-logs` (`401` unauthenticated), `/api/media/..%2Fanalytics.json` (`400`), untrusted `Origin` (`403`), security/CSP headers, `/robots.txt`, and `/sitemap.xml`.

### Untested / Blocked by Container Environment
- **Firebase Emulator Suite Runtime Tests (`firestore.rules` & `storage.rules`)**: `firebase` CLI `15.38.1` is installed, but **Java is not installed (`java: not found`)** and this container lacks interactive Firebase CLI login credentials. Therefore, local Java-backed Firebase Emulator runtime tests and live `storage.rules` emulator execution could not run here.
- **Firebase Storage Rules Cloud Deployment**: Not deployed automatically (requires your interactive Firebase CLI or Console session).
- **Live Authenticated Owner Browser E2E**: Interactive Google Sign-In popup as `sdtapu95@gmail.com` requires an interactive browser session.

### Remaining Risks
- **Starter-Tier Firebase Auth Token Revocation Flag (`LT_CHECK_TOKEN_REVOCATION`)**: Remains `"false"` by default in `.env.example` so Admin login works without IAM errors on Google-hosted projects. Server-side session revocation currently relies on `storage/auth_state.json`; persist `storage/` across container restarts or upgrade the project + enable `LT_CHECK_TOKEN_REVOCATION="true"`.
- **In-Memory Sliding-Window Rate Limiter**: `rateWindowMap` in `server.ts` is per-process; multi-instance horizontal scaling would require a shared store such as Redis.
- **Local Disk Storage Persistence**: Uploaded APKs, media, backups, and `audit_log.ndjson` under `storage/` reside on local disk; ensure persistent volume mounts or external backups in production.
- **APK Signing Cryptographic Verification**: `inspectApkFile` verifies ZIP integrity, `AndroidManifest.xml` fields, SHA-256 digest, and `META-INF/` presence, but does not cryptographically verify APK Signature Scheme v2/v3 signatures against a studio keystore.

### Required Manual Configuration
1. **Deploy `storage.rules`**:
   ```bash
   firebase login
   firebase deploy --only storage --project gen-lang-client-0741231968
   ```
2. **Restrict Firebase Browser API Key (HTTP Referrers)**:
   In Google Cloud Console -> APIs & Services -> Credentials -> edit the browser API key from `firebase-applet-config.json` -> Application restrictions -> Websites -> add:
   - `https://ais-dev-7tuw2gj4gvthfdhdmjtyxr-1003111844720.asia-east1.run.app/*`
   - `https://ais-pre-7tuw2gj4gvthfdhdmjtyxr-1003111844720.asia-east1.run.app/*`
   - Any custom production domain (`https://yourdomain.com/*`)
3. **Optional `LT_CHECK_TOKEN_REVOCATION="true"` (Only on User-Owned / Upgraded Projects)**:
   Upgrade `gen-lang-client-0741231968` out of Starter Tier if needed, grant `roles/firebaseauth.viewer` to the Cloud Run runtime service account in IAM, and set `LT_CHECK_TOKEN_REVOCATION="true"` in environment secrets.
4. **Run Firebase Emulator Suite Locally (With Java JDK 11+ Installed)**:
   `firebase emulators:exec --only firestore,storage --project gen-lang-client-0741231968 "npx tsx --test tests/security.test.ts"`

