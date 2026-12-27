/** @format */

import { ageDecrypt, ageEncrypt } from './age'
import { fail } from './errors'
import { gpgDecrypt, gpgEncrypt } from './gpg'
import { parseIdentities, parseRecipients } from './keys'
import { decodeUtf8, sopsDecrypt, sopsEncrypt, type SopsFormat } from './sops'

export { compileRegex, decodeUtf8 } from './sops'
export { generateKeyPair } from './age'
export { generateGpgKeyPair } from './gpg'
export { parseRecipients } from './keys'
export { generateRsaKeyPair, type RsaBits } from './rsa'
export { DekryptError } from './errors'

/** 'age' is a whole file encrypted without SOPS: an age file, or a GPG message when the keys are GPG keys. */
export type Format = SopsFormat | 'age'
export type Mode = 'decrypt' | 'encrypt'

const ARMOR = '-----BEGIN AGE ENCRYPTED FILE-----'
const AGE_BINARY = 'age-encryption.org/v1\n'

const isGpg = (text: string) =>
    text.trimStart().startsWith('-----BEGIN PGP MESSAGE-----')
// A session key packet, which starts every message encrypted for a GPG key.
const isGpgBinary = (bytes: Uint8Array) =>
    [0x84, 0x85, 0xc1].includes(bytes[0]) && decodeUtf8(bytes) === undefined
const isAge = (text: string) => text.trimStart().startsWith(ARMOR)
const isAgeBinary = (bytes: Uint8Array) =>
    decodeUtf8(bytes.subarray(0, AGE_BINARY.length)) === AGE_BINARY

export function detectFormat(input: Uint8Array, mode: Mode): Format {
    if (isAgeBinary(input)) return 'age'
    const text = decodeUtf8(input)
    if (text === undefined)
        return mode === 'decrypt' && isGpgBinary(input) ? 'age' : 'binary'
    if (isAge(text) || isGpg(text)) return 'age'
    if (text.trimStart().startsWith('{')) {
        try {
            const root = JSON.parse(text) as Record<string, unknown>
            return mode === 'decrypt' &&
                Object.keys(root).sort().join() === 'data,sops' &&
                typeof root.data === 'string'
                ? 'binary'
                : 'json'
        } catch {
            // Not JSON: may still be a YAML flow mapping.
        }
    }
    const lines = text
        .split(/\r?\n/)
        .filter((l) => l.trim() && !l.startsWith('#'))
    if (lines.length && lines.every((l) => /^[A-Za-z_][\w.-]*=/.test(l)))
        return 'dotenv'
    if (
        lines.some((l) =>
            /^(?:"[^"]*"|'[^']*'|[^\s#:][^:]*):(?:\s|$)/.test(l)
        ) ||
        text.trimStart().startsWith('{')
    )
        return 'yaml'
    return mode === 'decrypt' ? 'yaml' : 'age'
}

export async function decrypt(
    input: Uint8Array,
    format: Format,
    keys: string
): Promise<Uint8Array> {
    if (!input.length) fail('input', 'Paste or drop a file first.')
    const identities = await parseIdentities(keys)
    if (format !== 'age') return sopsDecrypt(input, format, identities)
    const text = decodeUtf8(input)
    let plain: Uint8Array | undefined
    if (isAgeBinary(input)) plain = await ageDecrypt(input, identities.age)
    else if (isGpgBinary(input)) plain = await gpgDecrypt(input, identities.gpg)
    else if (text !== undefined && isAge(text))
        plain = await ageDecrypt(text, identities.age)
    else if (text !== undefined && isGpg(text))
        plain = await gpgDecrypt(text, identities.gpg)
    else fail('malformed', 'This is not an age or GPG encrypted file.')
    return (
        plain ??
        fail(
            'no-match',
            "Your key does not match any of this file's recipients."
        )
    )
}

export async function encrypt(
    input: Uint8Array,
    format: Format,
    recipients: string,
    encryptedRegex = ''
): Promise<string> {
    if (!input.length) fail('input', 'Paste or drop a file first.')
    const keys = await parseRecipients(recipients)
    const text = decodeUtf8(input)
    if (
        isAgeBinary(input) ||
        (text !== undefined && (isAge(text) || isGpg(text)))
    )
        fail('input', 'This is already an encrypted file. Use Decrypt instead.')
    if (
        format === 'binary' &&
        detectFormat(input, 'decrypt') === 'binary' &&
        text !== undefined
    ) {
        fail(
            'input',
            'This is already a SOPS encrypted file. Use Decrypt instead.'
        )
    }
    if (format === 'age') {
        if (keys.age.length && keys.gpg.length)
            fail(
                'input',
                'Only SOPS files can mix GPG keys with age or RSA keys. Choose a SOPS format, or keep one kind of key.'
            )
        return keys.gpg.length
            ? gpgEncrypt(input, keys.gpg)
            : ageEncrypt(
                  input,
                  keys.age.map((k) => k.recipient)
              )
    }
    return sopsEncrypt(
        input,
        format,
        keys,
        format === 'binary' ? '' : encryptedRegex
    )
}
