/** @format */

import type { AlpineComponent } from 'alpinejs'
import {
    compileRegex,
    decodeUtf8,
    decrypt,
    DekryptError,
    detectFormat,
    encrypt,
    generateGpgKeyPair,
    generateKeyPair,
    generateRsaKeyPair,
    parseRecipients,
    type Format,
    type Mode,
    type RsaBits,
} from './crypto'
import type { Message } from './fr'
import { locale, t, type Text } from './i18n'

const IDLE_MS = 5 * 60_000
const MAX_FILE_BYTES = 10 * 1024 * 1024

const FORMATS: Record<Format, { label: string; ext: string }> = {
    yaml: { label: 'SOPS YAML', ext: 'yaml' },
    json: { label: 'SOPS JSON', ext: 'json' },
    dotenv: { label: 'SOPS dotenv', ext: 'env' },
    binary: { label: 'SOPS binary', ext: 'bin' },
    age: { label: 'age or GPG', ext: 'txt' },
}

const messageOf = (e: unknown): Text =>
    e instanceof DekryptError ? [e.template, e.value] : 'Something went wrong.'

const check = (run: () => unknown): Text => {
    try {
        run()
        return ''
    } catch (e) {
        return messageOf(e)
    }
}

/** Shape only: gives `this` its type inside the component. */
const component = <T>(data: AlpineComponent<T>) => data

/** Holds no secrets: they all live in `session`. */
export const app = () =>
    component({
        /** Key of the session in the page. Wiping changes it, which replaces the session, so nothing can be missed. */
        sessionId: 0,
        status: '' as Text,
        left: IDLE_MS,
        // A deadline, not a counter: background tabs and sleeping computers slow timers down.
        deadline: 0,
        year: new Date().getFullYear(),
        // Set by the publishing workflow. Asking GitHub from the page would break "no request after loading".
        stars: import.meta.env.VITE_GITHUB_STARS as string | undefined,

        init() {
            this.restart()
            setInterval(() => this.tick(), 1000)
            document.addEventListener('visibilitychange', () => this.tick())
            for (const e of ['pointerdown', 'keydown', 'input', 'drop'])
                window.addEventListener(e, () => this.touch(), true)
            // Alpine updates the page in a microtask, so before the browser can freeze it and restore it later.
            window.addEventListener('pagehide', () => this.wipe(''))
            // Dropping a file outside the input would otherwise open it in the tab.
            for (const e of ['dragover', 'drop'])
                window.addEventListener(e, (event) => event.preventDefault())
        },
        restart() {
            this.deadline = Date.now() + IDLE_MS
            this.left = IDLE_MS
        },
        tick() {
            this.left = this.deadline - Date.now()
            if (this.left <= 0)
                this.wipe(
                    'Everything was wiped after 5 minutes without activity.'
                )
        },
        touch() {
            // Waking up after the deadline must wipe, not extend it.
            if (Date.now() < this.deadline) this.restart()
            else this.tick()
        },
        get french(): boolean {
            return locale.lang === 'fr-FR'
        },
        switchLanguage() {
            locale.lang = this.french ? 'en-GB' : 'fr-FR'
        },
        wipe(reason: Text) {
            this.sessionId++
            this.status = reason
            this.restart()
        },
        get countdown() {
            const seconds = Math.ceil(this.left / 1000)
            return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
        },
    })

type Kind = 'pem' | 'gpg' | 'age' | 'pq'

interface KeyFile {
    label: Text
    name: string
    text: string
    secret: boolean
}

const KINDS: Record<Kind, { label: string; files: string[]; hint: Message }> = {
    pem: {
        label: 'RSA',
        files: ['rsa-private.pem', 'rsa-public.pem', 'rsa-public.pub'],
        hint: 'To sign with OpenSSL, or to encrypt with SOPS and age, which read the public key in SSH format.',
    },
    gpg: {
        label: 'GPG',
        files: ['gpg-private.asc', 'gpg-public.asc'],
        hint: 'An RSA key for GnuPG: to sign Git commits, packages or files, or to encrypt with SOPS and GnuPG.',
    },
    age: {
        label: 'age',
        files: ['keys.txt', 'age-public.txt'],
        hint: 'The simplest choice to encrypt with SOPS or age. It cannot sign.',
    },
    pq: {
        label: 'Post-quantum age',
        files: ['keys-pq.txt', 'age-pq-public.txt'],
        hint: 'An age key that also resists future quantum computers. It needs sops 3.12 or age 1.3, or later, and cannot be mixed with other keys in one file.',
    },
}

interface Output {
    bytes: Uint8Array
    /** Null when the content is not text. */
    text: string | null
    format: Format
}

export const session = () =>
    component({
        formats: FORMATS,
        mode: 'keys' as Mode | 'keys',
        text: '',
        /** Exact file content. Kept until the text is edited, because a text box normalizes line endings. */
        file: null as Uint8Array | null,
        detected: null as Format | null,
        override: 'auto' as Format | 'auto',
        keys: '',
        showKeys: false,
        recipients: '',
        recipientError: '' as Text,
        regex: '',
        kinds: KINDS,
        keyType: 'rsa' as 'rsa' | 'age',
        rsaFormat: 'pem' as 'pem' | 'gpg',
        ageFormat: 'age' as 'age' | 'pq',
        gpgName: '',
        gpgEmail: '',
        // Text, because it is bound to a select.
        rsaBits: '3072',
        /** The latest key of each kind: its private file first, then its public ones. */
        created: [] as { kind: Kind; files: KeyFile[] }[],
        output: null as Output | null,
        revealed: false,
        error: '' as Text,
        busy: false,
        /** Drops the result of a run when the page was wiped or an input changed meanwhile. */
        run: 0,

        destroy() {
            this.run++
        },
        changed() {
            this.run++
            this.busy = false
            this.output = null
            this.error = ''
            this.$dispatch('changed')
        },
        bytes(): Uint8Array {
            return this.file ?? new TextEncoder().encode(this.text)
        },
        // Stored rather than computed on demand: it reads the whole input, and the page uses it in several places.
        detect() {
            const bytes = this.bytes()
            this.detected =
                bytes.length && this.mode !== 'keys'
                    ? detectFormat(bytes, this.mode)
                    : null
        },
        modeChanged() {
            this.changed()
            this.override = 'auto'
            this.detect()
        },
        textChanged() {
            this.changed()
            this.file = null
            this.detect()
        },

        get format(): Format | null {
            return this.override === 'auto' ? this.detected : this.override
        },
        get detectLabel(): Text {
            return this.detected
                ? ['Detect: {0}', FORMATS[this.detected].label]
                : 'Detect automatically'
        },
        get inputPlaceholder(): Text {
            return this.file?.length && !this.text
                ? ['Binary file loaded ({0} bytes)', this.file.length]
                : 'Paste here, or drop a file'
        },
        get submitLabel(): Text {
            if (this.busy) return 'Working…'
            return this.mode === 'keys' ? 'generate' : this.mode
        },
        get kind(): Kind {
            return this.keyType === 'age' ? this.ageFormat : this.rsaFormat
        },
        get files(): KeyFile[] {
            return this.created.find((c) => c.kind === this.kind)?.files ?? []
        },
        get regexUsed(): boolean {
            return this.format !== 'age' && this.format !== 'binary'
        },
        get regexError(): Text {
            return this.regex && this.regexUsed
                ? check(() => compileRegex(this.regex))
                : ''
        },
        get regexHint(): Text {
            return this.regex
                ? 'Only values under matching keys are encrypted. All other values and comments stay readable.'
                : 'Without it, everything is encrypted except keys that end in _unencrypted.'
        },
        /** Plaintext stays out of the page until it is revealed. */
        get preview(): string {
            if (!this.output) return ''
            if (this.output.text === null)
                return t(
                    'Binary content, {0} bytes. Download it to use it.',
                    this.output.bytes.length
                )
            return this.revealed ? this.output.text : '••••••••••••'
        },

        pick(ref: string) {
            this.$refs[ref].click()
        },
        async load(file: File | undefined, use: (bytes: Uint8Array) => void) {
            if (!file) return
            this.changed()
            const id = this.run
            if (file.size > MAX_FILE_BYTES) {
                this.error = 'This file is larger than 10 MB.'
                return
            }
            try {
                const content = new Uint8Array(await file.arrayBuffer())
                if (id === this.run) use(content)
            } catch {
                if (id === this.run) this.error = 'The file could not be read.'
            }
        },
        loadInput(file?: File) {
            return this.load(file, (bytes) => {
                this.file = bytes
                this.text = decodeUtf8(bytes) ?? ''
                this.detect()
            })
        },
        inputPicked(event: Event) {
            void this.loadInput(takeFile(event))
        },
        inputDropped(event: DragEvent) {
            if (!event.dataTransfer?.files.length) return
            event.preventDefault()
            void this.loadInput(event.dataTransfer.files[0])
        },
        keysPicked(event: Event, field: 'keys' | 'recipients') {
            void this.load(takeFile(event), (bytes) => {
                const text = decodeUtf8(bytes)
                if (text === undefined)
                    this.error = 'The key file is not a text file.'
                else {
                    this[field] = text
                    void this.recipientsChanged()
                }
            })
        },

        async recipientsChanged() {
            this.changed()
            const text = this.recipients
            const error = text.trim()
                ? await parseRecipients(text).then((): Text => '', messageOf)
                : ''
            if (text === this.recipients) this.recipientError = error
        },
        async createKeys(): Promise<{
            privateKey: string
            publicKey: string
            sshPublicKey?: string
        }> {
            const bits = Number(this.rsaBits) as RsaBits
            if (this.kind === 'pem') return generateRsaKeyPair(bits)
            if (this.kind === 'gpg')
                return generateGpgKeyPair(bits, this.gpgName, this.gpgEmail)
            const { identity, recipient } = await generateKeyPair(
                this.kind === 'pq'
            )
            return { privateKey: `${identity}\n`, publicKey: `${recipient}\n` }
        },

        async submit() {
            this.changed()
            const id = this.run
            this.busy = true
            try {
                const { mode } = this
                if (mode === 'keys') {
                    const { kind } = this
                    const { label, files } = KINDS[kind]
                    const size =
                        this.keyType === 'age' ? '' : `, ${this.rsaBits} bits`
                    const { privateKey, publicKey, sshPublicKey } =
                        await this.createKeys()
                    if (id === this.run) {
                        this.created = [
                            ...this.created.filter((c) => c.kind !== kind),
                            {
                                kind,
                                files: [
                                    {
                                        label: [
                                            '{0} private key{1}',
                                            label,
                                            size,
                                        ],
                                        name: files[0],
                                        text: privateKey,
                                        secret: true,
                                    },
                                    {
                                        label: [
                                            '{0} public key{1}',
                                            label,
                                            size,
                                        ],
                                        name: files[1],
                                        text: publicKey,
                                        secret: false,
                                    },
                                    ...(sshPublicKey
                                        ? [
                                              {
                                                  label: [
                                                      '{0} public key, SSH format',
                                                      label,
                                                  ] as const,
                                                  name: files[2],
                                                  text: sshPublicKey,
                                                  secret: false,
                                              },
                                          ]
                                        : []),
                                ],
                            },
                        ]
                    }
                    return
                }
                const format = this.format ?? 'yaml'
                const bytes =
                    mode === 'decrypt'
                        ? await decrypt(this.bytes(), format, this.keys)
                        : new TextEncoder().encode(
                              await encrypt(
                                  this.bytes(),
                                  format,
                                  this.recipients,
                                  this.regex
                              )
                          )
                if (id === this.run) {
                    this.revealed = mode === 'encrypt'
                    this.output = {
                        bytes,
                        text: decodeUtf8(bytes) ?? null,
                        format,
                    }
                }
            } catch (e) {
                if (id === this.run) this.error = messageOf(e)
            } finally {
                if (id === this.run) this.busy = false
            }
        },
        download() {
            if (!this.output) return
            const { bytes, format } = this.output
            save(
                new Uint8Array(bytes),
                this.mode === 'decrypt'
                    ? `decrypted.${FORMATS[format].ext}`
                    : format === 'age'
                      ? this.output.text?.startsWith('-----BEGIN PGP')
                          ? 'encrypted.asc'
                          : 'encrypted.age'
                      : `encrypted.${format === 'binary' ? 'json' : FORMATS[format].ext}`
            )
        },
        downloadKey(file: KeyFile) {
            save(file.text, file.name)
        },
    })

export const copyButton = () =>
    component({
        state: 'Copy' as Message,
        copy(text: string) {
            navigator.clipboard.writeText(text).then(
                () => (this.state = 'Copied'),
                () => (this.state = 'Copy failed')
            )
        },
    })

const PLACES: Message[] = [
    'in Tours',
    'in Bristol',
    'on the train',
    'in parallel',
]
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** The typing effect of the perspikapps.fr footer. */
export const typewriter = () =>
    component({
        place: 0,
        shown: Infinity,
        get text(): string {
            return t(PLACES[this.place]).slice(0, this.shown)
        },
        async init() {
            if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
            this.shown = 0
            for (;;) {
                while (this.shown < t(PLACES[this.place]).length) {
                    await wait(75)
                    this.shown++
                }
                await wait(2300)
                while (this.shown) {
                    await wait(40)
                    this.shown--
                }
                this.place = (this.place + 1) % PLACES.length
            }
        },
    })

function save(content: BlobPart, name: string) {
    const url = URL.createObjectURL(
        new Blob([content], { type: 'application/octet-stream' })
    )
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Empties the picker, so that picking the same file again works. */
function takeFile(event: Event): File | undefined {
    const picker = event.target as HTMLInputElement
    const file = picker.files?.[0]
    picker.value = ''
    return file
}
