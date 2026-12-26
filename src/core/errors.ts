export type ScanErrorCode =
  | 'EMPTY_INPUT'
  | 'INVALID_URL'
  | 'UNSUPPORTED_SCHEME'
  | 'URL_TOO_LONG'
  | 'TOR_UNAVAILABLE'
  | 'UNREACHABLE'
  | 'BROWSER_UNAVAILABLE'
  | 'SCAN_TIMEOUT'
  | 'SCAN_FAILED';

const HTTP_STATUS: Record<ScanErrorCode, number> = {
  EMPTY_INPUT: 400,
  INVALID_URL: 400,
  UNSUPPORTED_SCHEME: 400,
  URL_TOO_LONG: 400,
  TOR_UNAVAILABLE: 422,
  UNREACHABLE: 502,
  BROWSER_UNAVAILABLE: 500,
  SCAN_TIMEOUT: 504,
  SCAN_FAILED: 500,
};

export class ScanError extends Error {
  readonly code: ScanErrorCode;
  readonly httpStatus: number;
  readonly details?: unknown;

  constructor(code: ScanErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'ScanError';
    this.code = code;
    this.httpStatus = HTTP_STATUS[code];
    this.details = details;
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
