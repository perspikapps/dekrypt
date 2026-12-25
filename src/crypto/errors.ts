export type ErrorCode = 'invalid-key' | 'no-match' | 'unsupported' | 'malformed' | 'integrity' | 'input';

/** Messages must never contain user content: no keys, no values, no key names. */
export class DekryptError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export function fail(code: ErrorCode, message: string): never {
  throw new DekryptError(code, message);
}
