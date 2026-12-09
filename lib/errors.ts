export type FetchErrorCode =
  | 'BAD_PROTOCOL'
  | 'ROBOTS_DISALLOWED'
  | 'TIMEOUT'
  | 'HTTP_ERROR'
  | 'NOT_HTML'
  | 'TOO_LARGE'
  | 'TOO_MANY_REDIRECTS';

export class FetchError extends Error {
  public readonly code: FetchErrorCode;
  public readonly status?: number;

  constructor(code: FetchErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'FetchError';
    this.code = code;
    this.status = status;
  }
}
