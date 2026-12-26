import type { ScanErrorPayload, ScanReport, SessionInfo } from '../shared/types.js';

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

function extractError(data: unknown): ScanErrorPayload {
  if (data && typeof data === 'object' && 'error' in data) {
    const error = (data as { error?: unknown }).error;
    if (error && typeof error === 'object') {
      const record = error as Record<string, unknown>;
      return {
        code: typeof record.code === 'string' ? record.code : 'SCAN_FAILED',
        message: typeof record.message === 'string' ? record.message : 'The scan failed.',
        details: record.details,
      };
    }
  }
  return { code: 'SCAN_FAILED', message: 'The local server returned an unexpected response.' };
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown;
  } catch {
    return null;
  }
}

export async function fetchSession(): Promise<SessionInfo> {
  let response: Response;
  try {
    response = await fetch('/api/session', { headers: { Accept: 'application/json' }, cache: 'no-store' });
  } catch {
    throw new ApiError('NETWORK_ERROR', 'Could not reach the local LinkPreview server. Is it still running?', 0);
  }
  const data = await readJson(response);
  if (!response.ok) {
    const error = extractError(data);
    throw new ApiError(error.code, error.message, response.status, error.details);
  }
  return data as SessionInfo;
}

export async function requestScan(input: { url: string; allowThirdParty: boolean }): Promise<ScanReport> {
  let response: Response;
  try {
    response = await fetch('/api/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(input),
      cache: 'no-store',
    });
  } catch {
    throw new ApiError('NETWORK_ERROR', 'Could not reach the local LinkPreview server. Is it still running?', 0);
  }
  const data = await readJson(response);
  if (!response.ok) {
    const error = extractError(data);
    throw new ApiError(error.code, error.message, response.status, error.details);
  }
  if (!data || typeof data !== 'object') {
    throw new ApiError('SCAN_FAILED', 'The local server returned an empty scan report.', response.status);
  }
  return data as ScanReport;
}
