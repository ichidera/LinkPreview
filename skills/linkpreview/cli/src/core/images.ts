export interface ImageDimensions {
  width: number | null;
  height: number | null;
}

/**
 * Identify image bytes by signature, falling back to the declared content type only for SVG.
 * Returns a safe MIME type suitable for a data: URL, or null when the bytes are not a supported image.
 */
export function detectImageMime(buffer: Buffer, contentTypeHeader: string): string | null {
  if (buffer.length >= 8) {
    if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
      return 'image/png';
    }
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.length >= 6) {
    const head = buffer.subarray(0, 6).toString('ascii');
    if (head === 'GIF87a' || head === 'GIF89a') return 'image/gif';
  }
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  if (buffer.length >= 4 && buffer[0] === 0x00 && buffer[1] === 0x00 && buffer[2] === 0x01 && buffer[3] === 0x00) {
    return 'image/x-icon';
  }
  if (buffer.length >= 2 && buffer[0] === 0x42 && buffer[1] === 0x4d) return 'image/bmp';
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii');
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
  }
  const contentType = contentTypeHeader.toLowerCase();
  if (contentType === 'image/svg+xml' || contentType === 'image/svg') {
    if (looksLikeSvg(buffer)) return 'image/svg+xml';
  }
  return null;
}

function looksLikeSvg(buffer: Buffer): boolean {
  const head = buffer.subarray(0, 2048).toString('utf8').trimStart().toLowerCase();
  if (head.startsWith('<svg')) return true;
  if (head.startsWith('<?xml')) return head.includes('<svg');
  return false;
}

function readPng(buffer: Buffer): ImageDimensions | null {
  if (buffer.length < 24) return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function readGif(buffer: Buffer): ImageDimensions | null {
  if (buffer.length < 10) return null;
  return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
}

function readJpeg(buffer: Buffer): ImageDimensions | null {
  let offset = 2;
  while (offset + 3 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    let marker = buffer[offset + 1]!;
    while (marker === 0xff && offset + 2 < buffer.length) {
      offset += 1;
      marker = buffer[offset + 1]!;
    }
    offset += 2;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd9 || marker === 0xda) break;
    if (offset + 2 > buffer.length) break;
    const length = buffer.readUInt16BE(offset);
    if (length < 2) break;
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof) {
      if (offset + 7 > buffer.length) return null;
      return { height: buffer.readUInt16BE(offset + 3), width: buffer.readUInt16BE(offset + 5) };
    }
    offset += length;
  }
  return null;
}

function readWebp(buffer: Buffer): ImageDimensions | null {
  if (buffer.length < 30) return null;
  const chunk = buffer.subarray(12, 16).toString('ascii');
  if (chunk === 'VP8X') {
    const width = 1 + (buffer[24]! | (buffer[25]! << 8) | (buffer[26]! << 16));
    const height = 1 + (buffer[27]! | (buffer[28]! << 8) | (buffer[29]! << 16));
    return { width, height };
  }
  if (chunk === 'VP8 ') {
    if (buffer[23] !== 0x9d || buffer[24] !== 0x01 || buffer[25] !== 0x2a) return null;
    const width = buffer.readUInt16LE(26) & 0x3fff;
    const height = buffer.readUInt16LE(28) & 0x3fff;
    return { width, height };
  }
  if (chunk === 'VP8L') {
    if (buffer[20] !== 0x2f) return null;
    const bits = buffer.readUInt32LE(21);
    const width = 1 + (bits & 0x3fff);
    const height = 1 + ((bits >> 14) & 0x3fff);
    return { width, height };
  }
  return null;
}

function readIco(buffer: Buffer): ImageDimensions | null {
  if (buffer.length < 22) return null;
  const width = buffer[6] === 0 ? 256 : buffer[6]!;
  const height = buffer[7] === 0 ? 256 : buffer[7]!;
  return { width, height };
}

function readBmp(buffer: Buffer): ImageDimensions | null {
  if (buffer.length < 26) return null;
  const width = buffer.readInt32LE(18);
  const height = Math.abs(buffer.readInt32LE(22));
  return width > 0 && height > 0 ? { width, height } : null;
}

function readSvg(buffer: Buffer): ImageDimensions | null {
  const head = buffer.subarray(0, 4096).toString('utf8');
  const tag = /<svg\b[^>]*>/i.exec(head)?.[0];
  if (!tag) return null;
  const widthMatch = /\bwidth\s*=\s*["']\s*([\d.]+)(px)?\s*["']/i.exec(tag);
  const heightMatch = /\bheight\s*=\s*["']\s*([\d.]+)(px)?\s*["']/i.exec(tag);
  if (widthMatch && heightMatch) {
    const width = Math.round(Number(widthMatch[1]));
    const height = Math.round(Number(heightMatch[1]));
    if (width > 0 && height > 0) return { width, height };
  }
  const viewBox = /\bviewBox\s*=\s*["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)\s*["']/i.exec(tag);
  if (viewBox) {
    const width = Math.round(Number(viewBox[1]));
    const height = Math.round(Number(viewBox[2]));
    if (width > 0 && height > 0) return { width, height };
  }
  return { width: null, height: null };
}

/** Read intrinsic dimensions from common image formats. Returns nulls when unknown. */
export function readImageDimensions(mime: string, buffer: Buffer): ImageDimensions {
  try {
    let dims: ImageDimensions | null = null;
    switch (mime) {
      case 'image/png':
        dims = readPng(buffer);
        break;
      case 'image/jpeg':
        dims = readJpeg(buffer);
        break;
      case 'image/gif':
        dims = readGif(buffer);
        break;
      case 'image/webp':
        dims = readWebp(buffer);
        break;
      case 'image/x-icon':
        dims = readIco(buffer);
        break;
      case 'image/bmp':
        dims = readBmp(buffer);
        break;
      case 'image/svg+xml':
        dims = readSvg(buffer);
        break;
      default:
        dims = null;
    }
    if (!dims) return { width: null, height: null };
    const valid = (n: number | null): number | null => (typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 100_000 ? n : null);
    return { width: valid(dims.width), height: valid(dims.height) };
  } catch {
    return { width: null, height: null };
  }
}
