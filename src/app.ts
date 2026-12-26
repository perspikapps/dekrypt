import type { AlpineComponent } from 'alpinejs';
import {
  compileRegex,
  decodeUtf8,
  decrypt,
  DekryptError,
  detectFormat,
  encrypt,
  generateKeyPair,
  parseRecipients,
  type Format,
  type Mode,
} from './crypto';

const IDLE_MS = 5 * 60_000;
const MAX_FILE_BYTES = 10 * 1024 * 1024;

const FORMATS: Record<Format, { label: string; ext: string }> = {
  yaml: { label: 'SOPS YAML', ext: 'yaml' },
  json: { label: 'SOPS JSON', ext: 'json' },
  dotenv: { label: 'SOPS dotenv', ext: 'env' },
  binary: { label: 'SOPS binary', ext: 'bin' },
  age: { label: 'age', ext: 'txt' },
};

const messageOf = (e: unknown) => (e instanceof DekryptError ? e.message : 'Something went wrong while processing this file.');

const check = (run: () => unknown): string => {
  try {
    run();
    return '';
  } catch (e) {
    return messageOf(e);
  }
};

/** Shape only: gives `this` its type inside the component. */
const component = <T>(data: AlpineComponent<T>) => data;

/** Holds no secrets: they all live in `session`. */
export const app = () =>
  component({
    /** Key of the session in the page. Wiping changes it, which replaces the session, so nothing can be missed. */
    sessionId: 0,
    status: '',
    left: IDLE_MS,
    // A deadline, not a counter: background tabs and sleeping computers slow timers down.
    deadline: 0,
    year: new Date().getFullYear(),
    // Set by the publishing workflow. Asking GitHub from the page would break "no request after loading".
    stars: import.meta.env.VITE_GITHUB_STARS as string | undefined,

    init() {
      this.restart();
      setInterval(() => this.tick(), 1000);
      document.addEventListener('visibilitychange', () => this.tick());
      for (const e of ['pointerdown', 'keydown', 'input', 'drop']) window.addEventListener(e, () => this.touch(), true);
      // Alpine updates the page in a microtask, so before the browser can freeze it and restore it later.
      window.addEventListener('pagehide', () => this.wipe(''));
      // Dropping a file outside the input would otherwise open it in the tab.
      for (const e of ['dragover', 'drop']) window.addEventListener(e, (event) => event.preventDefault());
    },
    restart() {
      this.deadline = Date.now() + IDLE_MS;
      this.left = IDLE_MS;
    },
    tick() {
      this.left = this.deadline - Date.now();
      if (this.left <= 0) this.wipe('Everything was wiped after 5 minutes without activity.');
    },
    touch() {
      // Waking up after the deadline must wipe, not extend it.
      if (Date.now() < this.deadline) this.restart();
      else this.tick();
    },
    wipe(reason: string) {
      this.sessionId++;
      this.status = reason;
      this.restart();
    },
    get countdown() {
      const seconds = Math.ceil(this.left / 1000);
      return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    },
  });

interface Output {
  bytes: Uint8Array;
  /** Null when the content is not text. */
  text: string | null;
  format: Format;
}

export const session = () =>
  component({
    formats: FORMATS,
    mode: 'decrypt' as Mode,
    text: '',
    /** Exact file content. Kept until the text is edited, because a text box normalizes line endings. */
    file: null as Uint8Array | null,
    detected: null as Format | null,
    override: 'auto' as Format | 'auto',
    keys: '',
    showKeys: false,
    recipients: '',
    regex: '',
    pair: null as { identity: string; recipient: string } | null,
    output: null as Output | null,
    revealed: false,
    error: '',
    busy: false,
    /** Drops the result of a run when the page was wiped or an input changed meanwhile. */
    run: 0,

    destroy() {
      this.run++;
    },
    changed() {
      this.run++;
      this.busy = false;
      this.output = null;
      this.error = '';
      this.$dispatch('changed');
    },
    bytes(): Uint8Array {
      return this.file ?? new TextEncoder().encode(this.text);
    },
    // Stored rather than computed on demand: it reads the whole input, and the page uses it in several places.
    detect() {
      const bytes = this.bytes();
      this.detected = bytes.length ? detectFormat(bytes, this.mode) : null;
    },
    modeChanged() {
      this.changed();
      this.override = 'auto';
      this.detect();
    },
    textChanged() {
      this.changed();
      this.file = null;
      this.detect();
    },

    get format(): Format | null {
      return this.override === 'auto' ? this.detected : this.override;
    },
    get detectLabel(): string {
      return this.detected ? `Detect: ${FORMATS[this.detected].label}` : 'Detect automatically';
    },
    get inputPlaceholder(): string {
      return this.file?.length && !this.text ? `Binary file loaded (${this.file.length} bytes)` : 'Paste here, or drop a file';
    },
    get recipientError(): string {
      return this.recipients.trim() ? check(() => parseRecipients(this.recipients)) : '';
    },
    get regexUsed(): boolean {
      return this.format !== 'age' && this.format !== 'binary';
    },
    get regexError(): string {
      return this.regex && this.regexUsed ? check(() => compileRegex(this.regex)) : '';
    },
    get regexHint(): string {
      return this.regex
        ? 'Only values under matching keys are encrypted. All other values and comments stay readable.'
        : 'Without it, everything is encrypted except keys that end in _unencrypted.';
    },
    /** Plaintext stays out of the page until it is revealed. */
    get preview(): string {
      if (!this.output) return '';
      if (this.output.text === null) return `Binary content, ${this.output.bytes.length} bytes. Download it to use it.`;
      return this.revealed ? this.output.text : '••••••••••••';
    },

    pick(ref: string) {
      this.$refs[ref].click();
    },
    async load(file: File | undefined, use: (bytes: Uint8Array) => void) {
      if (!file) return;
      this.changed();
      const id = this.run;
      if (file.size > MAX_FILE_BYTES) {
        this.error = 'This file is larger than 10 MB.';
        return;
      }
      try {
        const content = new Uint8Array(await file.arrayBuffer());
        if (id === this.run) use(content);
      } catch {
        if (id === this.run) this.error = 'The file could not be read.';
      }
    },
    loadInput(file?: File) {
      return this.load(file, (bytes) => {
        this.file = bytes;
        this.text = decodeUtf8(bytes) ?? '';
        this.detect();
      });
    },
    inputPicked(event: Event) {
      void this.loadInput(takeFile(event));
    },
    inputDropped(event: DragEvent) {
      if (!event.dataTransfer?.files.length) return;
      event.preventDefault();
      void this.loadInput(event.dataTransfer.files[0]);
    },
    keysPicked(event: Event) {
      void this.load(takeFile(event), (bytes) => {
        const text = decodeUtf8(bytes);
        if (text === undefined) this.error = 'The key file is not a text file.';
        else this.keys = text;
      });
    },

    async generate() {
      const id = this.run;
      const created = await generateKeyPair();
      if (id === this.run) this.pair = created;
    },
    addRecipient(recipient: string) {
      this.changed();
      this.recipients = [this.recipients.trim(), recipient].filter(Boolean).join('\n');
    },

    async submit() {
      this.changed();
      const id = this.run;
      this.busy = true;
      try {
        const { mode } = this;
        const format = this.format ?? 'yaml';
        const bytes =
          mode === 'decrypt'
            ? await decrypt(this.bytes(), format, this.keys)
            : new TextEncoder().encode(await encrypt(this.bytes(), format, this.recipients, this.regex));
        if (id === this.run) {
          this.revealed = mode === 'encrypt';
          this.output = { bytes, text: decodeUtf8(bytes) ?? null, format };
        }
      } catch (e) {
        if (id === this.run) this.error = messageOf(e);
      } finally {
        if (id === this.run) this.busy = false;
      }
    },
    download() {
      if (!this.output) return;
      const { bytes, format } = this.output;
      const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' }));
      const a = document.createElement('a');
      a.href = url;
      a.download =
        this.mode === 'decrypt' ? `decrypted.${FORMATS[format].ext}` : format === 'age' ? 'encrypted.age' : `encrypted.${format === 'binary' ? 'json' : FORMATS[format].ext}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  });

export const copyButton = () =>
  component({
    state: 'Copy',
    copy(text: string) {
      navigator.clipboard.writeText(text).then(
        () => (this.state = 'Copied'),
        () => (this.state = 'Copy failed'),
      );
    },
  });

/** Empties the picker, so that picking the same file again works. */
function takeFile(event: Event): File | undefined {
  const picker = event.target as HTMLInputElement;
  const file = picker.files?.[0];
  picker.value = '';
  return file;
}
