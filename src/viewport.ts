import { crc32, inflateSync } from 'node:zlib';
import { z } from 'zod';
import { invariant } from './errors.js';
import type { EgoPage } from './ports.js';

// Chromium's viewport PNG is a non-interlaced 8-bit RGB or RGBA image.
// Check all chunks and decode the scanlines. An IHDR alone proves no image.
export function checkViewportPng(
  bytes: Buffer,
  size: { width: number; height: number; deviceScaleFactor: number },
) {
  const valid = (ok: boolean) =>
    invariant(
      ok,
      'INVALID_VIEWPORT_PNG',
      'Viewport capture is incomplete or cannot be decoded.',
    );
  valid(
    bytes.length > 40 &&
      bytes.length <= 104857600 &&
      bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
  );
  const pieces: Buffer[] = [];
  let width = 0,
    height = 0,
    channels = 0,
    end = false;
  for (let offset = 8; offset < bytes.length;) {
    valid(offset + 12 <= bytes.length && !end);
    const n = bytes.readUInt32BE(offset);
    const next = offset + 12 + n;
    valid(
      next <= bytes.length &&
        crc32(bytes.subarray(offset + 4, next - 4)) ===
          bytes.readUInt32BE(next - 4),
    );
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    const data = bytes.subarray(offset + 8, next - 4);
    if (type === 'IHDR') {
      valid(offset === 8 && n === 13);
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      channels = data[9] === 2 ? 3 : data[9] === 6 ? 4 : 0;
      valid(
        width > 0 &&
          height > 0 &&
          width * height <= 48000000 &&
          channels !== 0 &&
          data[8] === 8 &&
          data[10] === 0 &&
          data[11] === 0 &&
          data[12] === 0,
      );
      invariant(
        Math.abs(width - size.width * size.deviceScaleFactor) <= 1 &&
          Math.abs(height - size.height * size.deviceScaleFactor) <= 1,
        'VIEWPORT_SIZE_MISMATCH',
        'The PNG does not cover the observed viewport.',
      );
    } else {
      valid(width !== 0);
      if (type === 'IDAT') pieces.push(data);
      else if (type === 'IEND') {
        valid(n === 0);
        end = true;
      } else valid(/^[a-z]/.test(type) || type === 'PLTE');
    }
    offset = next;
  }
  valid(end && pieces.length > 0);
  const row = 1 + width * channels;
  const raw = inflateSync(Buffer.concat(pieces), {
    maxOutputLength: height * row,
  });
  valid(raw.length === height * row);
  for (let y = 0; y < height; y++) valid(raw[y * row]! <= 4);
  return { pixelWidth: width, pixelHeight: height };
}
const dimensions = z.tuple([
  z.number().positive(),
  z.number().positive(),
  z.number().positive(),
  z.number().positive(),
  z.string(),
  z.number(),
]);
async function metrics(page: EgoPage, origin: string) {
  const [width, height, deviceScaleFactor, scale, href, documentTime] =
    dimensions.parse(
      await page.evaluate(() => [
        window.innerWidth,
        window.innerHeight,
        window.devicePixelRatio,
        window.visualViewport?.scale ?? 1,
        location.href,
        performance.timeOrigin,
      ]),
    );
  invariant(
    new URL(href).origin === origin && scale === 1,
    'UNSTABLE_VIEWPORT',
    'Page origin changed or pinch zoom is active. Do not change the page to obtain evidence.',
  );
  return { width, height, deviceScaleFactor, href, documentTime };
}
// Capture in memory so no bytes leave the authorized host before the post-check.
// Do not supply a clip, fullPage, target selector or scroll the page.
export async function captureViewport(
  page: EgoPage,
  origin: string,
  check: () => Promise<void>,
) {
  await check();
  const before = await metrics(page, origin);
  const capturedAt = new Date().toISOString();
  const { data } = z.object({ data: z.string().min(1).max(140000000) }).parse(
    await page.cdp('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: false,
    }),
  );
  const after = await metrics(page, origin);
  await check();
  invariant(
    JSON.stringify(before) === JSON.stringify(after),
    'VIEWPORT_CHANGED',
    'Page, viewport or zoom changed during capture.',
  );
  const bytes = Buffer.from(data, 'base64');
  const { width, height, deviceScaleFactor } = before;
  return {
    bytes,
    metadata: {
      capturedAt,
      width,
      height,
      deviceScaleFactor,
      ...checkViewportPng(bytes, before),
    },
  };
}
