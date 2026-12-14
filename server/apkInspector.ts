import crypto from 'crypto';
import fs from 'fs';
import zlib from 'zlib';

export interface ParsedApkManifest {
  parsed: boolean;
  packageName?: string;
  versionName?: string;
  versionCode?: number;
  minSdkVersion?: number;
  targetSdkVersion?: number;
}

export interface ApkInspectionResult {
  validZipArchive: boolean;
  hasAndroidManifest: boolean;
  hasDexCode: boolean;
  hasSigningMeta: boolean;
  entryCount: number;
  sizeBytes: number;
  sha256: string;
  manifest: ParsedApkManifest;
}

const MAX_MANIFEST_COMPRESSED_BYTES = 2 * 1024 * 1024;
const MAX_MANIFEST_UNCOMPRESSED_BYTES = 4 * 1024 * 1024;

function readUtf8Length(buf: Buffer, offset: number): { length: number; next: number } {
  if (offset >= buf.length) return { length: 0, next: offset };
  let first = buf[offset];
  if ((first & 0x80) !== 0 && offset + 1 < buf.length) {
    const second = buf[offset + 1];
    return { length: ((first & 0x7f) << 8) | second, next: offset + 2 };
  }
  return { length: first, next: offset + 1 };
}

function readUtf16Length(buf: Buffer, offset: number): { length: number; next: number } {
  if (offset + 2 > buf.length) return { length: 0, next: offset };
  const first = buf.readUInt16LE(offset);
  if ((first & 0x8000) !== 0 && offset + 4 <= buf.length) {
    const second = buf.readUInt16LE(offset + 2);
    return { length: ((first & 0x7fff) << 16) | second, next: offset + 4 };
  }
  return { length: first, next: offset + 2 };
}

/**
 * Pure read-only parser for compiled Android binary XML (AXML) manifests.
 * Bounded against malformed offsets or oversized pools; never executes external binaries.
 */
export function parseBinaryAndroidManifest(buf: Buffer): ParsedApkManifest {
  try {
    if (buf.length < 16) return { parsed: false };
    const fileType = buf.readUInt16LE(0);
    const fileHeaderSize = buf.readUInt16LE(2);
    const fileSize = buf.readUInt32LE(4);
    if (fileType !== 0x0003 || fileHeaderSize < 8 || fileSize > buf.length) {
      return { parsed: false };
    }

    let pos = fileHeaderSize;
    const strings: string[] = [];
    const resourceIds: number[] = [];
    let packageName: string | undefined;
    let versionName: string | undefined;
    let versionCode: number | undefined;
    let minSdkVersion: number | undefined;
    let targetSdkVersion: number | undefined;

    let iterations = 0;
    while (pos + 8 <= buf.length && iterations < 10000) {
      iterations++;
      const chunkType = buf.readUInt16LE(pos);
      const headerSize = buf.readUInt16LE(pos + 2);
      const chunkSize = buf.readUInt32LE(pos + 4);
      if (chunkSize < 8 || pos + chunkSize > buf.length) break;

      if (chunkType === 0x0001 && pos + 28 <= buf.length) {
        // RES_STRING_POOL_TYPE
        const stringCount = Math.min(buf.readUInt32LE(pos + 8), 50000);
        const flags = buf.readUInt32LE(pos + 16);
        const stringsStart = buf.readUInt32LE(pos + 20);
        const isUtf8 = (flags & (1 << 8)) !== 0;
        const offsetsBase = pos + headerSize;
        const poolBase = pos + stringsStart;

        for (let i = 0; i < stringCount; i++) {
          if (offsetsBase + i * 4 + 4 > pos + chunkSize) break;
          const strRelOffset = buf.readUInt32LE(offsetsBase + i * 4);
          const strPos = poolBase + strRelOffset;
          if (strPos >= pos + chunkSize) {
            strings.push('');
            continue;
          }
          if (isUtf8) {
            const charLen = readUtf8Length(buf, strPos);
            const byteLen = readUtf8Length(buf, charLen.next);
            const end = Math.min(byteLen.next + byteLen.length, pos + chunkSize);
            strings.push(buf.toString('utf8', byteLen.next, end));
          } else {
            const charLen = readUtf16Length(buf, strPos);
            const byteLen = charLen.length * 2;
            const end = Math.min(charLen.next + byteLen, pos + chunkSize);
            strings.push(buf.toString('utf16le', charLen.next, end));
          }
        }
      } else if (chunkType === 0x0180) {
        // RES_XML_RESOURCE_MAP_TYPE
        const count = Math.floor((chunkSize - headerSize) / 4);
        for (let i = 0; i < count; i++) {
          resourceIds.push(buf.readUInt32LE(pos + headerSize + i * 4));
        }
      } else if (chunkType === 0x0102 && pos + headerSize + 20 <= buf.length) {
        // RES_XML_START_ELEMENT_TYPE
        const extBase = pos + headerSize;
        const elemNameIdx = buf.readInt32LE(extBase + 4);
        const attrStart = buf.readUInt16LE(extBase + 8);
        const attrSize = Math.max(20, buf.readUInt16LE(extBase + 10));
        const attrCount = Math.min(buf.readUInt16LE(extBase + 12), 200);
        const elemName = elemNameIdx >= 0 ? strings[elemNameIdx] || '' : '';

        if (elemName === 'manifest' || elemName === 'uses-sdk') {
          const attrsBase = extBase + attrStart;
          for (let a = 0; a < attrCount; a++) {
            const aPos = attrsBase + a * attrSize;
            if (aPos + 20 > pos + chunkSize) break;
            const nameIdx = buf.readInt32LE(aPos + 4);
            const rawValueIdx = buf.readInt32LE(aPos + 8);
            const dataType = buf[aPos + 15];
            const dataVal = buf.readInt32LE(aPos + 16);

            const attrName = nameIdx >= 0 ? strings[nameIdx] || '' : '';
            const resId = nameIdx >= 0 && nameIdx < resourceIds.length ? resourceIds[nameIdx] : 0;

            const strValue =
              rawValueIdx >= 0 && rawValueIdx < strings.length
                ? strings[rawValueIdx]
                : dataType === 0x03 && dataVal >= 0 && dataVal < strings.length
                ? strings[dataVal]
                : undefined;
            const intValue =
              dataType === 0x10 || dataType === 0x11 ? dataVal : undefined;

            if (elemName === 'manifest') {
              if (attrName === 'package' && strValue && !packageName) {
                packageName = strValue.trim();
              } else if (
                (attrName === 'versionCode' || resId === 0x0101021b) &&
                typeof intValue === 'number' &&
                intValue >= 1 &&
                versionCode === undefined
              ) {
                versionCode = intValue;
              } else if (
                (attrName === 'versionName' || resId === 0x0101021c) &&
                strValue &&
                !versionName
              ) {
                versionName = strValue.trim();
              }
            } else if (elemName === 'uses-sdk') {
              if (
                (attrName === 'minSdkVersion' || resId === 0x0101020c) &&
                typeof intValue === 'number' &&
                minSdkVersion === undefined
              ) {
                minSdkVersion = intValue;
              } else if (
                (attrName === 'targetSdkVersion' || resId === 0x01010270) &&
                typeof intValue === 'number' &&
                targetSdkVersion === undefined
              ) {
                targetSdkVersion = intValue;
              }
            }
          }
        }
      }

      pos += chunkSize;
    }

    const hasAnyField = Boolean(
      packageName || versionName || typeof versionCode === 'number'
    );
    return {
      parsed: hasAnyField,
      packageName,
      versionName,
      versionCode,
      minSdkVersion,
      targetSdkVersion,
    };
  } catch {
    return { parsed: false };
  }
}

/**
 * Performs read-only structural ZIP verification, SHA-256 hashing, and bounded
 * AXML AndroidManifest.xml parsing on an APK file. Never executes the file.
 */
export async function inspectApkFile(filePath: string): Promise<ApkInspectionResult> {
  const stat = await fs.promises.stat(filePath);
  const sizeBytes = stat.size;

  const sha256 = await new Promise<string>((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });

  const fd = await fs.promises.open(filePath, 'r');
  try {
    const headerBuf = Buffer.alloc(4);
    await fd.read(headerBuf, 0, 4, 0);
    const validLocalHeader =
      headerBuf[0] === 0x50 &&
      headerBuf[1] === 0x4b &&
      headerBuf[2] === 0x03 &&
      headerBuf[3] === 0x04;

    if (!validLocalHeader || sizeBytes < 22) {
      return {
        validZipArchive: false,
        hasAndroidManifest: false,
        hasDexCode: false,
        hasSigningMeta: false,
        entryCount: 0,
        sizeBytes,
        sha256,
        manifest: { parsed: false },
      };
    }

    const tailLen = Math.min(sizeBytes, 65557);
    const tailOffset = sizeBytes - tailLen;
    const tailBuf = Buffer.alloc(tailLen);
    await fd.read(tailBuf, 0, tailLen, tailOffset);

    let eocdPos = -1;
    for (let i = tailLen - 22; i >= 0; i--) {
      if (
        tailBuf[i] === 0x50 &&
        tailBuf[i + 1] === 0x4b &&
        tailBuf[i + 2] === 0x05 &&
        tailBuf[i + 3] === 0x06
      ) {
        eocdPos = i;
        break;
      }
    }

    if (eocdPos === -1) {
      return {
        validZipArchive: false,
        hasAndroidManifest: false,
        hasDexCode: false,
        hasSigningMeta: false,
        entryCount: 0,
        sizeBytes,
        sha256,
        manifest: { parsed: false },
      };
    }

    const totalEntries = tailBuf.readUInt16LE(eocdPos + 10);
    const cdSize = tailBuf.readUInt32LE(eocdPos + 12);
    const cdOffset = tailBuf.readUInt32LE(eocdPos + 16);

    if (cdOffset + cdSize > sizeBytes || cdSize > 16 * 1024 * 1024) {
      return {
        validZipArchive: true,
        hasAndroidManifest: false,
        hasDexCode: false,
        hasSigningMeta: false,
        entryCount: totalEntries,
        sizeBytes,
        sha256,
        manifest: { parsed: false },
      };
    }

    const cdBuf = Buffer.alloc(cdSize);
    await fd.read(cdBuf, 0, cdSize, cdOffset);

    let cursor = 0;
    let parsedEntries = 0;
    let hasAndroidManifest = false;
    let hasDexCode = false;
    let hasSigningMeta = false;
    let manifestLoc: {
      compressionMethod: number;
      compressedSize: number;
      uncompressedSize: number;
      localHeaderOffset: number;
    } | null = null;

    while (cursor + 46 <= cdBuf.length && parsedEntries < 50000) {
      if (
        cdBuf[cursor] !== 0x50 ||
        cdBuf[cursor + 1] !== 0x4b ||
        cdBuf[cursor + 2] !== 0x01 ||
        cdBuf[cursor + 3] !== 0x02
      ) {
        break;
      }
      const compressionMethod = cdBuf.readUInt16LE(cursor + 10);
      const compressedSize = cdBuf.readUInt32LE(cursor + 20);
      const uncompressedSize = cdBuf.readUInt32LE(cursor + 24);
      const nameLen = cdBuf.readUInt16LE(cursor + 28);
      const extraLen = cdBuf.readUInt16LE(cursor + 30);
      const commentLen = cdBuf.readUInt16LE(cursor + 32);
      const localHeaderOffset = cdBuf.readUInt32LE(cursor + 42);
      const nameStart = cursor + 46;
      const nameEnd = nameStart + nameLen;

      if (nameEnd > cdBuf.length) break;
      const entryName = cdBuf.toString('utf8', nameStart, nameEnd);

      if (entryName === 'AndroidManifest.xml') {
        hasAndroidManifest = true;
        manifestLoc = {
          compressionMethod,
          compressedSize,
          uncompressedSize,
          localHeaderOffset,
        };
      } else if (/^classes\d*\.dex$/.test(entryName)) {
        hasDexCode = true;
      } else if (entryName.startsWith('META-INF/')) {
        hasSigningMeta = true;
      }

      parsedEntries++;
      cursor = nameEnd + extraLen + commentLen;
    }

    let manifest: ParsedApkManifest = { parsed: false };
    if (
      manifestLoc &&
      manifestLoc.compressedSize > 0 &&
      manifestLoc.compressedSize <= MAX_MANIFEST_COMPRESSED_BYTES &&
      manifestLoc.uncompressedSize <= MAX_MANIFEST_UNCOMPRESSED_BYTES &&
      manifestLoc.localHeaderOffset + 30 <= sizeBytes
    ) {
      try {
        const localHdr = Buffer.alloc(30);
        await fd.read(localHdr, 0, 30, manifestLoc.localHeaderOffset);
        if (
          localHdr[0] === 0x50 &&
          localHdr[1] === 0x4b &&
          localHdr[2] === 0x03 &&
          localHdr[3] === 0x04
        ) {
          const lNameLen = localHdr.readUInt16LE(26);
          const lExtraLen = localHdr.readUInt16LE(28);
          const dataOffset = manifestLoc.localHeaderOffset + 30 + lNameLen + lExtraLen;
          if (dataOffset + manifestLoc.compressedSize <= sizeBytes) {
            const rawData = Buffer.alloc(manifestLoc.compressedSize);
            await fd.read(rawData, 0, manifestLoc.compressedSize, dataOffset);

            let xmlBuf: Buffer | null = null;
            if (manifestLoc.compressionMethod === 0) {
              xmlBuf = rawData;
            } else if (manifestLoc.compressionMethod === 8) {
              xmlBuf = zlib.inflateRawSync(rawData, {
                maxOutputLength: MAX_MANIFEST_UNCOMPRESSED_BYTES,
              });
            }
            if (xmlBuf) {
              manifest = parseBinaryAndroidManifest(xmlBuf);
            }
          }
        }
      } catch {
        manifest = { parsed: false };
      }
    }

    return {
      validZipArchive: true,
      hasAndroidManifest,
      hasDexCode,
      hasSigningMeta,
      entryCount: parsedEntries || totalEntries,
      sizeBytes,
      sha256,
      manifest,
    };
  } finally {
    await fd.close();
  }
}

export function detectImageExtension(buf: Buffer): 'png' | 'jpg' | 'webp' | null {
  if (buf.length < 12) return null;
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return 'png';
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpg';
  }
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'webp';
  }
  return null;
}
