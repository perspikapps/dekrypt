/** @format */

import type { Message } from '../fr'

export type ErrorCode =
    | 'invalid-key'
    | 'no-match'
    | 'unsupported'
    | 'malformed'
    | 'integrity'
    | 'input'

/** Messages must never contain user content: no keys, no values, no key names. */
export class DekryptError extends Error {
    constructor(
        readonly code: ErrorCode,
        /** The message before its placeholder is filled, to translate it. */
        readonly template: Message,
        readonly value: number = 0
    ) {
        super(template.replace('{0}', String(value)))
    }
}

export function fail(code: ErrorCode, message: Message, value?: number): never {
    throw new DekryptError(code, message, value)
}
