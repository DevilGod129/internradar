export type FetchErrorCode =
  | 'BAD_PROTOCOL'
  | 'ROBOTS_DISALLOWED'
  | 'TIMEOUT'
  | 'HTTP_ERROR'
  | 'NOT_HTML'
  | 'TOO_LARGE'
  | 'TOO_MANY_REDIRECTS'
  | 'NETWORK_ERROR'
  | 'UNSAFE_URL';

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

export type ModelErrorCode =
  | 'MODEL_HTTP_ERROR'
  | 'MODEL_INVALID_OUTPUT'
  | 'MODEL_TIMEOUT'
  | 'MODEL_RATE_LIMITED';

export class ModelError extends Error {
  public readonly code: ModelErrorCode;
  public readonly status?: number;

  constructor(code: ModelErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'ModelError';
    this.code = code;
    this.status = status;
  }
}

export type NotifyErrorCode =
  | 'NOTIFY_HTTP_ERROR'
  | 'NOTIFY_INVALID_URL'
  | 'NOTIFY_NETWORK_ERROR';

export class NotifyError extends Error {
  public readonly code: NotifyErrorCode;
  public readonly status?: number;

  constructor(code: NotifyErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'NotifyError';
    this.code = code;
    this.status = status;
  }
}

