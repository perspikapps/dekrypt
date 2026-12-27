/** @format */

import {
    Decrypter,
    Encrypter,
    type Identity,
    type Recipient,
} from 'age-encryption'
import {
    readKeys,
    readPrivateKeys,
    type PrivateKey,
    type PublicKey,
} from 'openpgp'
import type { Message } from '../fr'
import { DekryptError, fail } from './errors'
import { parseRsaIdentity, parseRsaRecipient } from './rsa'

/** SOPS and age take RSA keys as age keys. GPG keys work on their own. */
export interface Recipients {
    age: { name: string; recipient: string | Recipient }[]
    gpg: PublicKey[]
}
export interface Identities {
    age: (string | Identity)[]
    gpg: PrivateKey[]
}

// A -----BEGIN block up to its end, or the rest of the text when the end is missing.
const BLOCK = String.raw`-----BEGIN ([A-Z ]+)-----[\s\S]*?(?:-----END \1-----|(?![\s\S]))`

/** Reads age keys, one per line as in a keys.txt file, and PEM or GPG blocks. Blank lines and # comments are ignored. */
export async function parseIdentities(text: string): Promise<Identities> {
    const keys: Identities = { age: [], gpg: [] }
    for (const match of text.matchAll(new RegExp(`${BLOCK}|[^\\r\\n]+`, 'g'))) {
        const key = match[0].trim()
        if (!key || key.startsWith('#')) continue
        const invalid = (message: Message) =>
            fail(
                'invalid-key',
                message,
                text.slice(0, match.index).split('\n').length
            )
        if (match[1] === 'PGP PRIVATE KEY BLOCK') {
            const found = await readPrivateKeys({ armoredKeys: key }).catch(
                () =>
                    invalid(
                        'Line {0} starts a GPG private key that is damaged or incomplete.'
                    )
            )
            if (!found.every((k) => k.isDecrypted()))
                invalid(
                    'Line {0} starts a GPG private key that has a passphrase, which is not supported.'
                )
            keys.gpg.push(...found)
        } else if (match[1] === 'PRIVATE KEY') {
            keys.age.push(
                await parseRsaIdentity(key).catch(() =>
                    invalid(
                        'Line {0} starts a PEM private key that is damaged or is not an RSA key.'
                    )
                )
            )
        } else if (match[1]) {
            invalid(
                'Line {0} starts a key of an unsupported kind. Use an unencrypted PKCS#8 PEM (-----BEGIN PRIVATE KEY-----) or a GPG private key.'
            )
        } else {
            try {
                new Decrypter().addIdentity(key)
            } catch {
                invalid(
                    'Line {0} is not a valid private key (AGE-SECRET-KEY-1..., AGE-SECRET-KEY-PQ-1..., PEM or GPG).'
                )
            }
            keys.age.push(key)
        }
    }
    if (!keys.age.length && !keys.gpg.length)
        fail('invalid-key', 'Enter a private key.')
    return keys
}

export async function parseRecipients(text: string): Promise<Recipients> {
    const keys: Recipients = { age: [], gpg: [] }
    const found = [
        ...text.matchAll(
            new RegExp(`${BLOCK}|ssh-rsa[ \\t]+[^\\r\\n]+|[^\\s,]+`, 'g')
        ),
    ]
    if (!found.length) fail('invalid-key', 'Enter at least one public key.')
    for (const [i, [key, block]] of found.entries()) {
        const invalid = (message: Message) =>
            fail('invalid-key', message, i + 1)
        if (/^AGE-SECRET-KEY-/i.test(key) || block?.includes('PRIVATE KEY'))
            invalid(
                'Recipient {0} is a private key. Enter the matching public key.'
            )
        if (block === 'PGP PUBLIC KEY BLOCK') {
            for (const k of await readKeys({ armoredKeys: key }).catch(() =>
                invalid(
                    'Recipient {0} is a damaged or incomplete GPG public key.'
                )
            )) {
                await k
                    .getEncryptionKey()
                    .catch(() =>
                        invalid(
                            'Recipient {0} is a GPG key that cannot encrypt: it is expired, revoked, too weak or only signs.'
                        )
                    )
                if (
                    !keys.gpg.some(
                        (other) => other.getFingerprint() === k.getFingerprint()
                    )
                )
                    keys.gpg.push(k)
            }
            continue
        }
        let parsed: Recipients['age'][number]
        if (block === 'PUBLIC KEY' || key.startsWith('ssh-rsa')) {
            parsed = await parseRsaRecipient(key).catch((e) =>
                invalid(
                    e instanceof DekryptError
                        ? 'Recipient {0} is an RSA key with less than 2048 bits.'
                        : 'Recipient {0} is damaged or is not an RSA public key.'
                )
            )
        } else {
            try {
                // Hardware token recipients (age1tag...) are valid age but not something SOPS or this app can decrypt.
                if (block || /^age1tag/.test(key)) throw 0
                new Encrypter().addRecipient(key)
            } catch {
                invalid(
                    'Recipient {0} is not a valid public key (age1..., age1pq1..., PEM, ssh-rsa or GPG).'
                )
            }
            parsed = { name: key, recipient: key }
        }
        if (!keys.age.some((k) => k.name === parsed.name)) keys.age.push(parsed)
    }
    const pq = keys.age.filter((k) => k.name.startsWith('age1pq1')).length
    if (pq && pq !== keys.age.length + keys.gpg.length)
        fail(
            'invalid-key',
            'Do not mix age1pq1... with other recipients: the file would lose its post-quantum protection.'
        )
    return keys
}
