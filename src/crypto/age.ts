/** @format */

import {
    armor,
    Decrypter,
    Encrypter,
    generateHybridIdentity,
    generateX25519Identity,
    identityToRecipient,
    type Identity,
    type Recipient,
} from 'age-encryption'
import { fail } from './errors'

export async function ageEncrypt(
    data: Uint8Array,
    recipients: (string | Recipient)[]
): Promise<string> {
    const e = new Encrypter()
    for (const r of recipients) e.addRecipient(r)
    return armor.encode(await e.encrypt(data))
}

/** Returns undefined when no key matches. */
export async function ageDecrypt(
    file: string | Uint8Array,
    identities: (string | Identity)[]
): Promise<Uint8Array | undefined> {
    if (!identities.length) return undefined
    let data: Uint8Array
    try {
        data = typeof file === 'string' ? armor.decode(file) : file
    } catch {
        return fail(
            'malformed',
            'The armoured age data is damaged or incomplete.'
        )
    }
    const d = new Decrypter()
    for (const i of identities) d.addIdentity(i)
    try {
        return await d.decrypt(data)
    } catch (e) {
        if (e instanceof Error && e.message.startsWith('no identity matched'))
            return undefined
        return fail(
            'integrity',
            'Integrity check failed: the age data was altered or is damaged.'
        )
    }
}

/** Post-quantum keys need sops 3.12 or age 1.3. */
export async function generateKeyPair(
    postQuantum = false
): Promise<{ identity: string; recipient: string }> {
    const identity = await (postQuantum
        ? generateHybridIdentity()
        : generateX25519Identity())
    return { identity, recipient: await identityToRecipient(identity) }
}
