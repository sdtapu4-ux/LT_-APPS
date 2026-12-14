import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { createLtAppsApp } from '../server.ts';

function buildMinimalZip(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const dataBuf = entry.data;

    const localHdr = Buffer.alloc(30);
    localHdr.writeUInt32LE(0x04034b50, 0);
    localHdr.writeUInt16LE(20, 4);
    localHdr.writeUInt16LE(0, 8); // stored (uncompressed)
    localHdr.writeUInt32LE(dataBuf.length, 18);
    localHdr.writeUInt32LE(dataBuf.length, 22);
    localHdr.writeUInt16LE(nameBuf.length, 26);

    localParts.push(localHdr, nameBuf, dataBuf);

    const cdHdr = Buffer.alloc(46);
    cdHdr.writeUInt32LE(0x02014b50, 0);
    cdHdr.writeUInt16LE(20, 4);
    cdHdr.writeUInt16LE(20, 6);
    cdHdr.writeUInt16LE(0, 10); // stored
    cdHdr.writeUInt32LE(dataBuf.length, 20);
    cdHdr.writeUInt32LE(dataBuf.length, 24);
    cdHdr.writeUInt16LE(nameBuf.length, 28);
    cdHdr.writeUInt32LE(offset, 42);

    cdParts.push(cdHdr, nameBuf);
    offset += localHdr.length + nameBuf.length + dataBuf.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function buildSyntheticBinaryManifest(opts: {
  packageName: string;
  versionName: string;
  versionCode: number;
  minSdkVersion: number;
  targetSdkVersion: number;
}): Buffer {
  // Strings ordered cleanly for XML resource map alignment (indices 0..4 hold attribute names)
  const strings = [
    'versionCode', // 0 -> resId 0x0101021b
    'versionName', // 1 -> resId 0x0101021c
    'minSdkVersion', // 2 -> resId 0x0101020c
    'targetSdkVersion', // 3 -> resId 0x01010270
    'package', // 4 -> resId 0x00000000
    'manifest', // 5
    'uses-sdk', // 6
    opts.packageName, // 7
    opts.versionName, // 8
  ];

  // Encode UTF-8 string pool entries
  const encodedStrings: Buffer[] = [];
  const offsets: number[] = [];
  let strCursor = 0;
  for (const s of strings) {
    offsets.push(strCursor);
    const utf8 = Buffer.from(s, 'utf8');
    const entry = Buffer.concat([
      Buffer.from([s.length, utf8.length]),
      utf8,
      Buffer.from([0x00]),
    ]);
    encodedStrings.push(entry);
    strCursor += entry.length;
  }
  const strDataBuf = Buffer.concat(encodedStrings);
  const padLen = (4 - (strDataBuf.length % 4)) % 4;
  const paddedStrData = Buffer.concat([strDataBuf, Buffer.alloc(padLen)]);

  const stringPoolHdrSize = 28;
  const offsetsTableSize = strings.length * 4;
  const stringsStart = stringPoolHdrSize + offsetsTableSize;
  const stringPoolChunkSize = stringsStart + paddedStrData.length;
  const stringPoolChunk = Buffer.alloc(stringPoolChunkSize);
  stringPoolChunk.writeUInt16LE(0x0001, 0); // RES_STRING_POOL_TYPE
  stringPoolChunk.writeUInt16LE(stringPoolHdrSize, 2);
  stringPoolChunk.writeUInt32LE(stringPoolChunkSize, 4);
  stringPoolChunk.writeUInt32LE(strings.length, 8);
  stringPoolChunk.writeUInt32LE(1 << 8, 16); // UTF-8 flag
  stringPoolChunk.writeUInt32LE(stringsStart, 20);
  offsets.forEach((off, i) => {
    stringPoolChunk.writeUInt32LE(off, stringPoolHdrSize + i * 4);
  });
  paddedStrData.copy(stringPoolChunk, stringsStart);

  // Resource ID map chunk (indices 0..4)
  const resIds = [0x0101021b, 0x0101021c, 0x0101020c, 0x01010270, 0x00000000];
  const resMapChunk = Buffer.alloc(8 + resIds.length * 4);
  resMapChunk.writeUInt16LE(0x0180, 0);
  resMapChunk.writeUInt16LE(8, 2);
  resMapChunk.writeUInt32LE(resMapChunk.length, 4);
  resIds.forEach((id, i) => resMapChunk.writeUInt32LE(id, 8 + i * 4));

  function makeStartElement(
    nameIdx: number,
    attrs: Array<{ nameIdx: number; rawStrIdx: number; dataType: number; dataVal: number }>
  ): Buffer {
    const headerSize = 16;
    const extSize = 20;
    const attrSize = 20;
    const totalSize = headerSize + extSize + attrs.length * attrSize;
    const buf = Buffer.alloc(totalSize);
    buf.writeUInt16LE(0x0102, 0); // RES_XML_START_ELEMENT_TYPE
    buf.writeUInt16LE(headerSize, 2);
    buf.writeUInt32LE(totalSize, 4);

    // ext at headerSize (16)
    buf.writeInt32LE(-1, headerSize + 0);
    buf.writeInt32LE(nameIdx, headerSize + 4);
    buf.writeUInt16LE(extSize, headerSize + 8); // attrStart relative to extBase
    buf.writeUInt16LE(attrSize, headerSize + 10);
    buf.writeUInt16LE(attrs.length, headerSize + 12);

    attrs.forEach((a, i) => {
      const base = headerSize + extSize + i * attrSize;
      buf.writeInt32LE(-1, base + 0);
      buf.writeInt32LE(a.nameIdx, base + 4);
      buf.writeInt32LE(a.rawStrIdx, base + 8);
      buf.writeUInt16LE(8, base + 12);
      buf[base + 15] = a.dataType;
      buf.writeInt32LE(a.dataVal, base + 16);
    });

    return buf;
  }

  const manifestElem = makeStartElement(5, [
    { nameIdx: 4, rawStrIdx: 7, dataType: 0x03, dataVal: 7 }, // package
    { nameIdx: 0, rawStrIdx: -1, dataType: 0x10, dataVal: opts.versionCode }, // versionCode
    { nameIdx: 1, rawStrIdx: 8, dataType: 0x03, dataVal: 8 }, // versionName
  ]);

  const usesSdkElem = makeStartElement(6, [
    { nameIdx: 2, rawStrIdx: -1, dataType: 0x10, dataVal: opts.minSdkVersion },
    { nameIdx: 3, rawStrIdx: -1, dataType: 0x10, dataVal: opts.targetSdkVersion },
  ]);

  const body = Buffer.concat([stringPoolChunk, resMapChunk, manifestElem, usesSdkElem]);
  const fileHdr = Buffer.alloc(8);
  fileHdr.writeUInt16LE(0x0003, 0); // RES_XML_TYPE
  fileHdr.writeUInt16LE(8, 2);
  fileHdr.writeUInt32LE(8 + body.length, 4);

  return Buffer.concat([fileHdr, body]);
}

describe('LT APPS Production Security Test Suite', () => {
  let tmpRoot: string;
  let server: http.Server;
  let baseUrl: string;

  const issuedTokens = new Map<string, DecodedIdToken>();
  const mockDocs = new Map<string, Record<string, unknown>>();
  let uploadedPubApkId = '';
  let uploadedPubApkSha = '';

  const ownerAuthTime = Math.floor(Date.now() / 1000) - 60;

  before(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lt-apps-sec-test-'));

    issuedTokens.set('owner-token-1', {
      uid: 'owner-uid-1',
      email: 'sdtapu95@gmail.com',
      email_verified: true,
      auth_time: ownerAuthTime,
    } as DecodedIdToken);

    issuedTokens.set('owner-token-2', {
      uid: 'owner-uid-1',
      email: 'sdtapu95@gmail.com',
      email_verified: true,
      auth_time: ownerAuthTime,
    } as DecodedIdToken);

    issuedTokens.set('owner-token-fresh', {
      uid: 'owner-uid-1',
      email: 'sdtapu95@gmail.com',
      email_verified: true,
      auth_time: ownerAuthTime + 10000,
    } as DecodedIdToken);

    issuedTokens.set('owner-unverified', {
      uid: 'owner-uid-1',
      email: 'sdtapu95@gmail.com',
      email_verified: false,
      auth_time: ownerAuthTime,
    } as DecodedIdToken);

    issuedTokens.set('attacker-token', {
      uid: 'attacker-uid-99',
      email: 'attacker@example.com',
      email_verified: true,
      auth_time: ownerAuthTime,
    } as DecodedIdToken);

    const app = await createLtAppsApp({
      storageRoot: tmpRoot,
      disableVite: true,
      verifyToken: async (token: string) => {
        const found = issuedTokens.get(token);
        if (!found) throw new Error('Invalid token');
        return found;
      },
      fetchFirestoreDoc: async (col: string, id: string) => {
        return mockDocs.get(`${col}/${id}`) || null;
      },
      fetchPublishedApps: async () => [
        { slug: 'safe-app', updatedAt: '2026-12-01T00:00:00Z' },
        { slug: 'evil<tag>', updatedAt: '2026-12-01' },
      ],
    });

    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected TCP port');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    if (tmpRoot && fs.existsSync(tmpRoot)) {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('rejects unauthenticated, unverified, and non-owner admin requests while admitting verified owner', async () => {
    const noToken = await fetch(`${baseUrl}/api/admin/verify`, {
      headers: { 'X-LT-Client': 'lt-apps-web' },
    });
    assert.equal(noToken.status, 401);

    const badToken = await fetch(`${baseUrl}/api/admin/verify`, {
      headers: { Authorization: 'Bearer forged-jwt', 'X-LT-Client': 'lt-apps-web' },
    });
    assert.equal(badToken.status, 401);

    const unverifiedOwner = await fetch(`${baseUrl}/api/admin/verify`, {
      headers: { Authorization: 'Bearer owner-unverified', 'X-LT-Client': 'lt-apps-web' },
    });
    assert.equal(unverifiedOwner.status, 403);

    const attacker = await fetch(`${baseUrl}/api/admin/verify`, {
      headers: { Authorization: 'Bearer attacker-token', 'X-LT-Client': 'lt-apps-web' },
    });
    assert.equal(attacker.status, 403);

    const validOwner = await fetch(`${baseUrl}/api/admin/verify`, {
      headers: { Authorization: 'Bearer owner-token-1', 'X-LT-Client': 'lt-apps-web' },
    });
    assert.equal(validOwner.status, 200);
    const body = (await validOwner.json()) as { authorized: boolean; email: string };
    assert.equal(body.authorized, true);
    assert.equal(body.email, 'sdtapu95@gmail.com');
  });

  it('enforces CSRF header protection and strict CORS allowlist on /api/admin/*', async () => {
    const missingCsrf = await fetch(`${baseUrl}/api/admin/audit`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer owner-token-1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action: 'TEST',
        targetType: 'app',
        targetId: 'app-1',
        summary: 'Should be blocked without X-LT-Client or Origin',
      }),
    });
    assert.equal(missingCsrf.status, 403);

    const disallowedOrigin = await fetch(`${baseUrl}/api/admin/verify`, {
      headers: {
        Origin: 'https://evil-attacker.example',
        Authorization: 'Bearer owner-token-1',
        'X-LT-Client': 'lt-apps-web',
      },
    });
    assert.equal(disallowedOrigin.status, 403);

    const prevAllowedOrigins = process.env.ALLOWED_ORIGINS;
    process.env.ALLOWED_ORIGINS = 'https://lt-apps.pages.dev';
    try {
      const allowedPagesOrigin = await fetch(`${baseUrl}/api/public/download-counts`, {
        headers: {
          Origin: 'https://lt-apps.pages.dev',
        },
      });
      assert.equal(allowedPagesOrigin.status, 200);
      assert.equal(
        allowedPagesOrigin.headers.get('access-control-allow-origin'),
        'https://lt-apps.pages.dev'
      );
      assert.equal(
        allowedPagesOrigin.headers.get('access-control-expose-headers'),
        'Content-Disposition'
      );

      const stillBlockedOrigin = await fetch(`${baseUrl}/api/public/download-counts`, {
        headers: {
          Origin: 'https://evil-attacker.example',
        },
      });
      assert.equal(stillBlockedOrigin.status, 403);
    } finally {
      if (prevAllowedOrigins === undefined) {
        delete process.env.ALLOWED_ORIGINS;
      } else {
        process.env.ALLOWED_ORIGINS = prevAllowedOrigins;
      }
    }
  });

  it('validates APK structure, blocks fake APKs, and parses AndroidManifest.xml safely in memory', async () => {
    // 1. Non-.apk extension rejected
    const txtForm = new FormData();
    txtForm.append(
      'apk',
      new Blob([Buffer.from('not an apk')], { type: 'text/plain' }),
      'payload.exe'
    );
    const badExtRes = await fetch(`${baseUrl}/api/admin/upload-apk`, {
      method: 'POST',
      headers: { Authorization: 'Bearer owner-token-1', 'X-LT-Client': 'lt-apps-web' },
      body: txtForm,
    });
    assert.equal(badExtRes.status, 400);

    // 2. Spoofed .apk without ZIP header rejected
    const fakeApkForm = new FormData();
    fakeApkForm.append(
      'apk',
      new Blob([Buffer.from('MZ executable masquerading as apk')], {
        type: 'application/vnd.android.package-archive',
      }),
      'fake.apk'
    );
    const fakeRes = await fetch(`${baseUrl}/api/admin/upload-apk`, {
      method: 'POST',
      headers: { Authorization: 'Bearer owner-token-1', 'X-LT-Client': 'lt-apps-web' },
      body: fakeApkForm,
    });
    assert.equal(fakeRes.status, 400);

    // 3. Valid ZIP missing AndroidManifest.xml rejected
    const noManifestZip = buildMinimalZip([
      { name: 'readme.txt', data: Buffer.from('missing manifest') },
    ]);
    const noManifestForm = new FormData();
    noManifestForm.append('apk', new Blob([new Uint8Array(noManifestZip)]), 'incomplete.apk');
    const noManifestRes = await fetch(`${baseUrl}/api/admin/upload-apk`, {
      method: 'POST',
      headers: { Authorization: 'Bearer owner-token-1', 'X-LT-Client': 'lt-apps-web' },
      body: noManifestForm,
    });
    assert.equal(noManifestRes.status, 400);

    // 4. Authentic ZIP + binary AXML AndroidManifest.xml accepted and inspected
    const axml = buildSyntheticBinaryManifest({
      packageName: 'com.lt.testapp',
      versionName: '2.4.1',
      versionCode: 24,
      minSdkVersion: 24,
      targetSdkVersion: 35,
    });
    const validApk = buildMinimalZip([
      { name: 'AndroidManifest.xml', data: axml },
      { name: 'classes.dex', data: Buffer.from('dex\n039\0') },
      { name: 'META-INF/CERT.RSA', data: Buffer.from('sig') },
    ]);
    uploadedPubApkSha = crypto.createHash('sha256').update(validApk).digest('hex');

    const validForm = new FormData();
    validForm.append('apk', new Blob([new Uint8Array(validApk)]), 'LT Test App v2.4.1.apk');
    const okRes = await fetch(`${baseUrl}/api/admin/upload-apk`, {
      method: 'POST',
      headers: { Authorization: 'Bearer owner-token-1', 'X-LT-Client': 'lt-apps-web' },
      body: validForm,
    });
    assert.equal(okRes.status, 200);
    const data = (await okRes.json()) as {
      storageId: string;
      sha256: string;
      sizeBytes: number;
      hasDexCode: boolean;
      hasSigningMeta: boolean;
      manifest: {
        parsed: boolean;
        packageName: string;
        versionName: string;
        versionCode: number;
        minSdkVersion: number;
        targetSdkVersion: number;
      };
    };
    uploadedPubApkId = data.storageId;
    assert.equal(data.sha256, uploadedPubApkSha);
    assert.equal(data.sizeBytes, validApk.length);
    assert.equal(data.hasDexCode, true);
    assert.equal(data.hasSigningMeta, true);
    assert.equal(data.manifest.parsed, true);
    assert.equal(data.manifest.packageName, 'com.lt.testapp');
    assert.equal(data.manifest.versionName, '2.4.1');
    assert.equal(data.manifest.versionCode, 24);
    assert.equal(data.manifest.minSdkVersion, 24);
    assert.equal(data.manifest.targetSdkVersion, 35);
  });

  it('blocks path traversal and spoofed image uploads while serving verified media safely', async () => {
    const mediaTraversal = await fetch(`${baseUrl}/api/media/..%2Fanalytics.json`);
    assert.equal(mediaTraversal.status, 400);

    const apkTraversal = await fetch(`${baseUrl}/api/admin/apk/..%2Fanalytics`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer owner-token-1', 'X-LT-Client': 'lt-apps-web' },
    });
    assert.equal(apkTraversal.status, 400);

    // Spoofed executable disguised as PNG
    const badImgForm = new FormData();
    badImgForm.append(
      'image',
      new Blob([Buffer.from('MZ\x90\x00not-a-real-png-image')], { type: 'image/png' }),
      'evil.png'
    );
    const badImgRes = await fetch(`${baseUrl}/api/admin/upload-media`, {
      method: 'POST',
      headers: { Authorization: 'Bearer owner-token-1', 'X-LT-Client': 'lt-apps-web' },
      body: badImgForm,
    });
    assert.equal(badImgRes.status, 400);

    // Real PNG header upload + safe serving headers
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
      0x49, 0x48, 0x44, 0x52,
    ]);
    const okImgForm = new FormData();
    okImgForm.append('image', new Blob([pngBytes], { type: 'image/png' }), 'icon.png');
    const okImgRes = await fetch(`${baseUrl}/api/admin/upload-media`, {
      method: 'POST',
      headers: { Authorization: 'Bearer owner-token-1', 'X-LT-Client': 'lt-apps-web' },
      body: okImgForm,
    });
    assert.equal(okImgRes.status, 200);
    const imgMeta = (await okImgRes.json()) as { url: string };

    const getMedia = await fetch(`${baseUrl}${imgMeta.url}`);
    assert.equal(getMedia.status, 200);
    assert.equal(getMedia.headers.get('content-type'), 'image/png');
    assert.equal(getMedia.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(getMedia.headers.get('content-security-policy'));
  });

  it('keeps draft APKs private and streams only published APKs with verified download accounting', async () => {
    mockDocs.set('apps/draft-app', {
      status: 'draft',
      slug: 'draft-app',
      apkStorageId: uploadedPubApkId,
    });
    mockDocs.set('apps/pub-app', {
      status: 'published',
      slug: 'pub-app',
      currentVersionName: '2.4.1',
      apkStorageId: uploadedPubApkId,
    });

    const draftDl = await fetch(`${baseUrl}/api/apps/draft-app/download`);
    assert.equal(draftDl.status, 403);

    const pubDl = await fetch(`${baseUrl}/api/apps/pub-app/download`);
    assert.equal(pubDl.status, 200);
    assert.equal(
      pubDl.headers.get('content-type'),
      'application/vnd.android.package-archive'
    );
    const bytes = Buffer.from(await pubDl.arrayBuffer());
    const downloadedSha = crypto.createHash('sha256').update(bytes).digest('hex');
    assert.equal(downloadedSha, uploadedPubApkSha);

    const countsRes = await fetch(`${baseUrl}/api/public/download-counts`);
    assert.equal(countsRes.status, 200);
    const counts = (await countsRes.json()) as {
      countsByApp: Record<string, number>;
      totalVerifiedDownloads: number;
    };
    assert.equal(counts.countsByApp['pub-app'], 1);
    assert.equal(counts.countsByApp['draft-app'] || 0, 0);
    assert.equal(counts.totalVerifiedDownloads, 1);
  });

  it('rejects prototype pollution in backups and performs non-destructive dry-run validation', async () => {
    const pollutedRes = await fetch(`${baseUrl}/api/admin/backup/validate`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer owner-token-1',
        'X-LT-Client': 'lt-apps-web',
        'Content-Type': 'application/json',
      },
      body: '{"__proto__":{"polluted":true},"platform":"LT APPS","exportedAt":"2026-12-14T00:00:00Z","apps":[],"categories":[],"announcements":[]}',
    });
    assert.equal(pollutedRes.status, 400);

    const validBundleRes = await fetch(`${baseUrl}/api/admin/backup/validate`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer owner-token-1',
        'X-LT-Client': 'lt-apps-web',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        platform: 'LT APPS',
        exportedAt: '2026-12-14T00:00:00.000Z',
        apps: [
          {
            id: 'app-1',
            title: 'Kestrel',
            slug: 'kestrel',
            packageName: 'com.lt.kestrel',
            status: 'published',
          },
        ],
        categories: [],
        announcements: [],
      }),
    });
    assert.equal(validBundleRes.status, 200);
    const valBody = (await validBundleRes.json()) as {
      valid: boolean;
      counts: { apps: number };
    };
    assert.equal(valBody.valid, true);
    assert.equal(valBody.counts.apps, 1);
  });

  it('maintains tamper-evident SHA-256 hash-chained server audit logs and detects tampering', async () => {
    const post1 = await fetch(`${baseUrl}/api/admin/audit`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer owner-token-1',
        'X-LT-Client': 'lt-apps-web',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action: 'APP_PUBLISHED',
        targetType: 'app',
        targetId: 'pub-app',
        summary: 'Published pub-app v2.4.1',
      }),
    });
    assert.equal(post1.status, 201);

    const logsRes = await fetch(`${baseUrl}/api/admin/audit-logs`, {
      headers: {
        Authorization: 'Bearer owner-token-1',
        'X-LT-Client': 'lt-apps-web',
      },
    });
    assert.equal(logsRes.status, 200);
    const logsData = (await logsRes.json()) as {
      chainValid: boolean;
      entries: Array<{ id: string }>;
    };
    assert.equal(logsData.chainValid, true);
    assert.ok(logsData.entries.length >= 2);

    // Tamper with audit_log.ndjson on disk inside temp dir and confirm detection
    const auditFile = path.join(tmpRoot, 'audit_log.ndjson');
    const original = fs.readFileSync(auditFile, 'utf8');
    fs.writeFileSync(auditFile, original.replace('Published pub-app', 'Tampered pub-app'));

    const tamperedRes = await fetch(`${baseUrl}/api/admin/audit-logs`, {
      headers: {
        Authorization: 'Bearer owner-token-1',
        'X-LT-Client': 'lt-apps-web',
      },
    });
    assert.equal(tamperedRes.status, 200);
    const tamperedData = (await tamperedRes.json()) as { chainValid: boolean };
    assert.equal(tamperedData.chainValid, false);
  });

  it('immediately invalidates tokens on logout and revokes older sessions on revoke-sessions', async () => {
    const logoutRes = await fetch(`${baseUrl}/api/admin/logout`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer owner-token-1',
        'X-LT-Client': 'lt-apps-web',
      },
    });
    assert.equal(logoutRes.status, 200);

    const replayAfterLogout = await fetch(`${baseUrl}/api/admin/verify`, {
      headers: {
        Authorization: 'Bearer owner-token-1',
        'X-LT-Client': 'lt-apps-web',
      },
    });
    assert.equal(replayAfterLogout.status, 401);

    // owner-token-2 is still active before revoke-sessions
    const revokeRes = await fetch(`${baseUrl}/api/admin/revoke-sessions`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer owner-token-2',
        'X-LT-Client': 'lt-apps-web',
      },
    });
    assert.equal(revokeRes.status, 200);

    // Older auth_time token is now rejected
    const olderSession = await fetch(`${baseUrl}/api/admin/verify`, {
      headers: {
        Authorization: 'Bearer owner-token-2',
        'X-LT-Client': 'lt-apps-web',
      },
    });
    assert.equal(olderSession.status, 401);

    // Fresh token issued after revoke cutoff is accepted
    const freshSession = await fetch(`${baseUrl}/api/admin/verify`, {
      headers: {
        Authorization: 'Bearer owner-token-fresh',
        'X-LT-Client': 'lt-apps-web',
      },
    });
    assert.equal(freshSession.status, 200);
  });

  it('escapes XML and filters unsafe slugs in /sitemap.xml', async () => {
    const res = await fetch(`${baseUrl}/sitemap.xml`);
    assert.equal(res.status, 200);
    const xml = await res.text();
    assert.ok(xml.includes('/apps/safe-app'));
    assert.ok(!xml.includes('evil<tag>'));
  });

  it('denies non-owner and unverified callers across all owner publishing & backup APIs', async () => {
    const callers = [
      { label: 'anonymous', header: undefined },
      { label: 'unverified owner', header: 'Bearer owner-unverified' },
      { label: 'non-owner attacker', header: 'Bearer attacker-token' },
    ];

    for (const caller of callers) {
      const baseHeaders: Record<string, string> = {
        'X-LT-Client': 'lt-apps-web',
        'Content-Type': 'application/json',
      };
      if (caller.header) baseHeaders.Authorization = caller.header;

      const auditRes = await fetch(`${baseUrl}/api/admin/audit`, {
        method: 'POST',
        headers: baseHeaders,
        body: JSON.stringify({
          action: 'APP_PUBLISHED',
          targetType: 'app',
          targetId: 'pub-app',
          summary: `Unauthorized publish attempt by ${caller.label}`,
        }),
      });
      assert.ok(
        auditRes.status === 401 || auditRes.status === 403,
        `${caller.label} should be denied /api/admin/audit`
      );

      const snapshotRes = await fetch(`${baseUrl}/api/admin/backup/snapshot`, {
        method: 'POST',
        headers: baseHeaders,
        body: JSON.stringify({
          platform: 'LT APPS',
          exportedAt: '2026-12-14T00:00:00Z',
          apps: [],
        }),
      });
      assert.ok(
        snapshotRes.status === 401 || snapshotRes.status === 403,
        `${caller.label} should be denied /api/admin/backup/snapshot`
      );
    }
  });

  it('enforces default-deny, owner-only writes, and immutability in firestore.rules and storage.rules', () => {
    const firestoreRules = fs.readFileSync(
      path.resolve(process.cwd(), 'firestore.rules'),
      'utf8'
    );
    const storageRules = fs.readFileSync(
      path.resolve(process.cwd(), 'storage.rules'),
      'utf8'
    );

    // Firestore invariants
    assert.ok(firestoreRules.includes('allow read, write: if false;'));
    assert.ok(
      firestoreRules.includes("request.auth.token.email == 'sdtapu95@gmail.com'")
    );
    assert.ok(
      firestoreRules.includes('request.auth.token.email_verified == true')
    );
    assert.ok(firestoreRules.includes("existing().status == 'published' || isOwnerAdmin()"));
    assert.ok(
      firestoreRules.includes('allow create: if isOwnerAdmin()')
    );
    assert.ok(
      firestoreRules.includes('allow update: if false;') &&
        firestoreRules.includes('allow delete: if false;')
    );

    // Storage invariants
    assert.ok(storageRules.includes('allow read, write: if false;'));
    assert.ok(
      storageRules.includes("request.auth.token.email == 'sdtapu95@gmail.com'")
    );
    assert.ok(
      storageRules.includes('request.auth.token.email_verified == true')
    );
    assert.ok(storageRules.includes('match /apks/{appId}/{fileName}'));
    assert.ok(storageRules.includes('match /media/{fileName}'));
    assert.ok(storageRules.includes('match /media/{appId}/{fileName}'));
    assert.ok(storageRules.includes('match /backups/{fileName}'));
    assert.ok(storageRules.includes('150 * 1024 * 1024'));
    assert.ok(storageRules.includes('5 * 1024 * 1024'));
    assert.ok(storageRules.includes('25 * 1024 * 1024'));
    assert.ok(storageRules.includes('allow update: if false;'));
  });

  it('rate-limits repeated invalid authentication attempts', async () => {
    let hit429 = false;
    for (let i = 0; i < 25; i++) {
      const res = await fetch(`${baseUrl}/api/admin/verify`, {
        headers: {
          Authorization: `Bearer bad-token-${i}`,
          'X-LT-Client': 'lt-apps-web',
        },
      });
      if (res.status === 429) {
        hit429 = true;
        break;
      }
    }
    assert.equal(hit429, true);
  });
});

