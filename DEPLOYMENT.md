# LT APPS — Free GitHub + Cloudflare Pages + Express Deployment Guide

## Architecture Overview

LT APPS uses a split-compatible architecture so the static UI can run on **Cloudflare Pages ($0/mo)** while preserving the **Node.js + Express backend (`server.ts`)** and existing **Firebase project (`gen-lang-client-0741231968`)**:

- **Static Frontend (`dist/`)**: React 19 + TypeScript + Vite SPA hosted on **Cloudflare Pages** with SPA routing (`public/_redirects`) and popup-safe security headers (`public/_headers`).
- **Firebase Authentication, Cloud Firestore & Storage**: Connects directly from the browser using public project metadata in `firebase-applet-config.json` and hardened `firestore.rules` / `storage.rules`. Owner access remains restricted to `sdtapu95@gmail.com` (`email_verified == true`).
- **Express Backend (`server.ts`)**: Handles server-side Firebase ID token verification, APK ZIP + `AndroidManifest.xml` inspection, SHA-256 verification, verified APK streaming/download counters, media uploads, audit log hash chaining, and JSON backup validation. Configured via `VITE_API_BASE_URL` on the frontend and strict `ALLOWED_ORIGINS` CORS on the backend.

> **Important Security Note**: Never commit `.env`, `.env.local`, service account JSON credentials, `storage/`, or private API tokens to GitHub. Keep secrets only in your GitHub Repository Secrets and backend host environment settings.

---

## 1. Free Backend Hosting Options (No Mandatory Payment)

Cloudflare Pages hosts static assets (`dist/`) and cannot run this Node.js `fs`/`multer`/`firebase-admin` Express server natively. Choose any of these free options (`$0`, no credit card required):

1. **Render Free Web Service** (Recommended zero-card PaaS)
   - Connect your GitHub repo -> **New Web Service** -> **Free** instance (`$0/month`).
   - **Build Command**: `npm ci --omit=dev` (or `npm ci`)
   - **Start Command**: `npm start`
   - **Health Check Path**: `/api/health`
   - *Free-tier caveat*: Spins down after ~15 minutes of inactivity (first request after idle takes ~30–50s), and local disk (`storage/`) resets on redeploys or container restarts.
2. **Koyeb Free Tier**
   - Deploy from GitHub -> **Free** web service (`$0/month`, no credit card required).
   - **Run Command**: `npm start` on port `3000` (or platform `PORT`).
   - *Free-tier caveat*: Ephemeral local container filesystem (`storage/` resets on redeploy).
3. **Self-Hosted Always-Free Linux VM + Cloudflare Tunnel (`cloudflared`)**
   - If you require persistent local disk (`storage/apks/`, `storage/media/`, `storage/audit_log.ndjson`) across restarts without paying for a managed disk, run `npm ci --omit=dev && npm start` on a persistent Linux machine behind a free **Cloudflare Tunnel**.

### Required Environment Variables on Your Express Host

Set these in your Node host's Environment Variables dashboard (never commit them to git):

- `NODE_ENV` = `production`
- `LT_OWNER_EMAIL` = `sdtapu95@gmail.com`
- `LT_CHECK_TOKEN_REVOCATION` = `false` (set `true` only if Firebase Auth Viewer IAM role is granted)
- `ALLOWED_ORIGINS` = `https://<your-pages-project>.pages.dev` (comma-separated if you also use a custom domain)
- `APP_URL` = `https://<your-express-backend-host>`

---

## 2. Configure GitHub Repository & Automated Workflow

The workflow at `.github/workflows/ci-deploy.yml` runs on every push/PR to `main` and:
1. Runs `npm ci`, `npm run lint` (`tsc --noEmit`), `npx eslint firestore.rules`, and `npx tsx --test tests/security.test.ts`.
2. Builds `dist/` via `npm run build` with `VITE_API_BASE_URL`.
3. Deploys `dist/` to Cloudflare Pages on `main` pushes when `vars.CLOUDFLARE_PROJECT_NAME` is configured.

### GitHub Variables (`Settings -> Secrets and variables -> Actions -> Variables`)
- `CLOUDFLARE_PROJECT_NAME`: Your Cloudflare Pages project name (e.g., `lt-apps`)
- `VITE_API_BASE_URL`: Your live Express backend HTTPS URL (e.g., `https://lt-apps-api.onrender.com`, no trailing slash)

### GitHub Secrets (`Settings -> Secrets and variables -> Actions -> Secrets`)
- `CLOUDFLARE_API_TOKEN`: Cloudflare API Token with **Account -> Cloudflare Pages -> Edit** permission
- `CLOUDFLARE_ACCOUNT_ID`: Your Cloudflare Account ID (found in the Cloudflare Dashboard URL or Pages overview sidebar)

*(Alternative: You can also connect your GitHub repository directly inside **Cloudflare Pages -> Workers & Pages -> Create -> Pages -> Connect to Git** with build command `npm run build`, output directory `dist`, and environment variable `VITE_API_BASE_URL`.)*

---

## 3. Firebase Console Configuration for Your Live Domain

Once Cloudflare Pages assigns your live URL (e.g., `https://lt-apps.pages.dev`):

1. **Authorize Domain for Google Sign-In**:
   - Open **Firebase Console -> Authentication -> Settings -> Authorized domains -> Add domain**.
   - Add `<your-pages-project>.pages.dev` (and any custom domain). Without this, Admin Console Google Sign-In popup will fail with `auth/unauthorized-domain`.
2. **Restrict Browser API Key HTTP Referrers**:
   - Open **Google Cloud Console -> APIs & Services -> Credentials** -> select your Firebase Web API key.
   - Under **Application restrictions -> Websites**, restrict to:
     - `https://<your-pages-project>.pages.dev/*`
     - `https://gen-lang-client-0741231968.firebaseapp.com/*`
     - `http://localhost:3000/*` (keep only if testing locally)
3. **Deploy Storage Security Rules** (if not yet applied):
   ```bash
   npx firebase-tools deploy --only storage --project gen-lang-client-0741231968
   ```

---

## 4. Verify After Deployment

1. Open `https://<your-express-backend-host>/api/health` -> confirm JSON `{"status":"ok",...}`.
2. Open `https://<your-pages-project>.pages.dev` -> verify public catalog loads and client-side routes (`/apps`, `/about`, `/admin`) refresh without 404s.
3. Sign in at `/admin` as `sdtapu95@gmail.com` -> verify Owner Console loads storage stats and audit logs from your Express backend.
