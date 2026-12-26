import type { ImageAttempt, ImageField, ImageStatus } from '../../shared/types.js';
import type { AssetResult, AssetStore } from '../assets.js';
import { isHttpUrl } from '../url.js';

export interface ImageCandidate {
  source: string;
  url: string | null;
}

export interface ResolveImageParams {
  key: string;
  label: string;
  candidates: ImageCandidate[];
  assets: AssetStore;
  resourceType: string;
  maxBytes: number;
  placeholderLetter: string;
}

function describeFailure(asset: AssetResult): string {
  if (asset.blocked) return 'blocked third-party request';
  if (asset.status >= 400) return `HTTP ${asset.status}`;
  if (asset.error) return asset.error;
  return 'request failed';
}

/** Try image candidates in order; the first usable image is embedded as a data: URL. */
export async function resolveImageField(params: ResolveImageParams): Promise<ImageField> {
  const attempts: ImageAttempt[] = [];
  let blockedFailures = 0;
  let httpNotFound = false;
  let urlCandidates = 0;
  let nonImageFailures = 0;

  for (let index = 0; index < params.candidates.length; index += 1) {
    const candidate = params.candidates[index]!;
    if (!candidate.url || !isHttpUrl(candidate.url)) {
      attempts.push({ source: candidate.source, found: false, note: 'tag missing or has no URL' });
      continue;
    }
    urlCandidates += 1;
    const asset = await params.assets.get(candidate.url, params.resourceType, {
      maxBytes: params.maxBytes,
      image: true,
    });
    if (asset.ok && asset.imageMime && asset.dataUrl) {
      const dimensions = asset.imageWidth && asset.imageHeight ? `${asset.imageWidth}×${asset.imageHeight}` : asset.imageMime;
      attempts.push({ source: candidate.source, url: candidate.url, found: true, note: dimensions });
      return {
        key: params.key,
        label: params.label,
        url: candidate.url,
        dataUrl: asset.dataUrl,
        status: 'ok',
        width: asset.imageWidth,
        height: asset.imageHeight,
        bytes: asset.byteLength,
        contentType: asset.imageMime,
        source: candidate.source,
        fallbackUsed: index > 0,
        attempts,
        placeholderLetter: params.placeholderLetter,
      };
    }
    let note: string;
    if (!asset.ok) {
      note = describeFailure(asset);
      if (asset.blocked) blockedFailures += 1;
      if (asset.status === 404 || asset.status === 410) httpNotFound = true;
    } else {
      nonImageFailures += 1;
      const kind = asset.contentTypeHeader || 'unknown content type';
      note = `not a supported image (${kind})`;
    }
    attempts.push({ source: candidate.source, url: candidate.url, found: false, note });
  }

  let status: ImageStatus;
  let note: string;
  if (urlCandidates === 0) {
    status = 'placeholder';
    note = 'No image tag with a usable URL was found.';
  } else if (blockedFailures > 0 && nonImageFailures === 0 && !httpNotFound) {
    status = 'blocked';
    note = 'Every image candidate was blocked because it is hosted on a third-party origin. Allow third-party requests for this scan to load it.';
  } else if (httpNotFound) {
    status = 'missing';
    note = 'The image candidates could not be loaded.';
  } else {
    status = 'error';
    note = 'No usable image could be loaded from the candidates.';
  }

  return {
    key: params.key,
    label: params.label,
    url: null,
    dataUrl: null,
    status,
    width: null,
    height: null,
    bytes: null,
    contentType: null,
    source: null,
    fallbackUsed: false,
    attempts,
    placeholderLetter: params.placeholderLetter,
    note,
  };
}

export function cloneImageField(field: ImageField, overrides: Partial<ImageField>): ImageField {
  return {
    ...field,
    attempts: field.attempts.map((attempt) => ({ ...attempt })),
    ...overrides,
  };
}
