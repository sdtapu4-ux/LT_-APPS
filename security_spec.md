# Security Specification — LT APPS

## 1. Data & Platform Invariants
1. **Default-Deny Baseline**: Every unspecified Cloud Firestore (`firestore.rules`) and Firebase Storage (`storage.rules`) path is denied by default.
2. **Exclusive Owner Identity**: Administrative privileges in both Cloud Firestore (`isOwnerAdmin()`), Firebase Storage (`isOwnerAdmin()`), and the Express API (`requireOwnerAuth`) require `email_verified == true` and exact email match with the authorized studio owner (`sdtapu95@gmail.com` / `LT_OWNER_EMAIL`). Client-side role flags are never trusted.
3. **Catalog & Release Visibility**: Public `get` and `list` queries on `/apps/{appId}` strictly require `status == 'published'`. Public `app_versions` reads require an `active` or `archived` version belonging to a `published` parent app. `/api/apps/:appId/download` streams binaries exclusively when the parent app is `published` and the requested version is publicly permitted (or an authenticated verified owner requests preview).
4. **PII Isolation & Audit Immutability**: `/inquiries/{inquiryId}` accepts visitor `create` only with `status == 'new'`, empty/absent `adminNote`, and server timestamps (`request.time`); updates can only alter `status`, `adminNote`, and `updatedAt`. `/admin_activity/{logId}` rejects all `update` and `delete` operations (`if false`). The Express backend mirrors admin events to an append-only, SHA-256 hash-chained log (`storage/audit_log.ndjson`).
5. **Session Revocation & CSRF/CORS**: `/api/admin/*` routes verify Firebase ID tokens via Firebase Admin SDK, enforce token revocation checks (`POST /api/admin/logout` and `POST /api/admin/revoke-sessions`), require same-origin / explicit `X-LT-Client: lt-apps-web` headers, enforce an origin allowlist, apply sliding-window rate limits, and emit CSP + HSTS + `nosniff` security headers.
6. **Read-Only APK Inspection**: Uploaded APKs are size-capped (150 MB), validated for ZIP structure, checked for `AndroidManifest.xml`, hashed with SHA-256, and inspected strictly in memory via read-only binary AXML parsing (`server/apkInspector.ts`) with ZIP-bomb size caps. Uploaded APKs are never executed.

## 2. Adversarial Verification Matrix
1. **Unauthenticated Admin API Access**: Request to `/api/admin/verify` without Bearer token -> `401 Unauthorized`.
2. **Non-Owner Authenticated Token**: Verified Firebase token for `attacker@example.com` -> `403 Forbidden`.
3. **Unverified Owner Email Spoof**: Token with `email: 'sdtapu95@gmail.com'`, `email_verified: false` -> `403 Forbidden`.
4. **Post-Logout & Session Revocation Replay**: Reusing a token after `/api/admin/logout` or older `auth_time` after `/api/admin/revoke-sessions` -> `401 Unauthorized`.
5. **Cross-Origin & CSRF Bypass**: Cross-origin request from untrusted `Origin` or state-changing `/api/admin/*` request lacking `X-LT-Client` -> `403 Forbidden`.
6. **Non-APK / Corrupt ZIP Upload**: Uploading non-`.apk` or fake ZIP without `AndroidManifest.xml` -> `400 Bad Request`.
7. **Image Spoofing & Path Traversal**: Uploading non-image bytes as `.png` or requesting `/api/media/..%2Fanalytics.json` -> `400 Bad Request`.
8. **Draft APK Download Bypass**: Unauthenticated `GET /api/apps/:appId/download` against a `draft` application -> `403 Forbidden`.
9. **Prototype Pollution in Backup Validation**: Sending `__proto__` or `constructor` keys to `/api/admin/backup/validate` -> `400 Bad Request`.
10. **Audit Chain Tampering**: Modifying an entry in `storage/audit_log.ndjson` -> `GET /api/admin/audit-logs` flags `chainValid: false`.
11. **Rate Limit Enforcement**: Bursting `/api/admin/verify` beyond threshold -> `429 Too Many Requests`.
12. **Firestore Rule Guardrails**: Shadow fields, spoofed `ownerId`, forged `createdAt`, oversized `apkSizeBytes`, or mutating `/admin_activity` -> rejected by `firestore.rules`.
