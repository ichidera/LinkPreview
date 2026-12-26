// Minimal deterministic PNG generator for test fixtures (solid colour or seeded noise).
// Noise images use uncompressed deflate blocks so they are heavy on purpose.

import zlib from 'node:zlib';

export type Rgb = readonly [number, number, number];

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const BYTES_PER_PIXEL = 3;
const FILTER_NONE = 0;
const MAX_BYTE = 0xff;
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

export interface PngOptions {
  /** Fill each pixel from a seeded generator instead of a solid colour (harder to compress). */
  noise?: boolean;
  seed?: number;
}

export function makePng(width: number, height: number, color: Rgb = [29, 78, 216], options: PngOptions = {}): Buffer {
  const rowLength = 1 + width * BYTES_PER_PIXEL;
  const raw = Buffer.alloc(rowLength * height);
  let state = (options.seed ?? 0x9e3779b9) >>> 0;
  const nextByte = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 24) & MAX_BYTE;
  };
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * rowLength;
    raw[rowStart] = FILTER_NONE;
    for (let x = 0; x < width; x += 1) {
      const pixel = rowStart + 1 + x * BYTES_PER_PIXEL;
      if (options.noise) {
        raw[pixel] = nextByte();
        raw[pixel + 1] = nextByte();
        raw[pixel + 2] = nextByte();
      } else {
        raw[pixel] = color[0];
        raw[pixel + 1] = color[1];
        raw[pixel + 2] = color[2];
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  const compressed = zlib.deflateSync(raw, { level: options.noise ? 0 : 9 });
  return Buffer.concat([PNG_SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', compressed), chunk('IEND', Buffer.alloc(0))]);
}
