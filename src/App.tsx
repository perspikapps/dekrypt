import { useCallback, useEffect, useRef, useState, type ComponentProps, type DragEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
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
import { GitHubLink } from './GitHubLink';
import { REPOSITORY, SiteFooter } from './SiteFooter';
import logoMark from './assets/logo-mark.svg';

const IDLE_MS = 5 * 60_000;
const MAX_FILE_BYTES = 10 * 1024 * 1024;

const FORMATS: Record<Format, { label: string; ext: string }> = {
  yaml: { label: 'SOPS YAML', ext: 'yaml' },
  json: { label: 'SOPS JSON', ext: 'json' },
  dotenv: { label: 'SOPS dotenv', ext: 'env' },
  binary: { label: 'SOPS binary', ext: 'bin' },
  age: { label: 'age', ext: 'txt' },
};

const PRIVATE_FIELD = { autoComplete: 'off', autoCorrect: 'off', autoCapitalize: 'off', spellCheck: false, 'data-1p-ignore': true, 'data-lpignore': 'true' };

const messageOf = (e: unknown) => (e instanceof DekryptError ? e.message : 'Something went wrong while processing this file.');

const check = (run: () => unknown): string => {
  try {
    run();
    return '';
  } catch (e) {
    return messageOf(e);
  }
};

/** All secrets live in Session's state. Wiping unmounts it, so nothing can be missed. */
export function App() {
  const [session, setSession] = useState(0);
  const [status, setStatus] = useState('');
  const wipe = useCallback((reason: string) => {
    setSession((n) => n + 1);
    setStatus(reason);
  }, []);

  useEffect(() => {
    // Synchronous, because the browser may freeze the page right after this event and restore it later.
    const onHide = () => flushSync(() => wipe(''));
    // Dropping a file outside the input would otherwise open it in the tab.
    const block = (e: Event) => e.preventDefault();
    window.addEventListener('pagehide', onHide);
    window.addEventListener('dragover', block);
    window.addEventListener('drop', block);
    return () => {
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('dragover', block);
      window.removeEventListener('drop', block);
    };
  }, [wipe]);

  return (
    <>
      <header className="sticky top-0 z-10 border-b border-line bg-card">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 px-4 py-3">
          <h1 className="flex items-center gap-2 text-2xl">
            <img src={logoMark} alt="" className="h-8 max-[359px]:hidden" />
            <span>
              de<span className="text-accent">Krypt</span>
            </span>
          </h1>
          <div className="flex items-center gap-2 sm:gap-3">
            <IdleTimer key={session} onIdle={() => wipe('Everything was wiped after 5 minutes without activity.')} />
            <button type="button" className="btn" onClick={() => wipe('Everything was wiped.')}>
              Wipe all
            </button>
            <GitHubLink />
          </div>
        </div>
      </header>
      <div className="mx-auto max-w-3xl px-4 pb-16">
        <p className="mt-6 max-w-prose">Encrypt and decrypt SOPS and age secrets in this tab. Nothing is sent, nothing is stored.</p>
        <p role="status" className="hint mt-1 min-h-5">
          {status}
        </p>
        <main>
          <Session key={session} onActivity={() => setStatus('')} />
        </main>
        <HowLocal />
      </div>
      <SiteFooter />
    </>
  );
}

function IdleTimer({ onIdle }: { onIdle: () => void }) {
  const [left, setLeft] = useState(IDLE_MS);
  const idle = useRef(onIdle);
  idle.current = onIdle;

  useEffect(() => {
    // A deadline, not a counter: background tabs and sleeping computers slow timers down.
    let deadline = Date.now() + IDLE_MS;
    const tick = () => {
      const ms = deadline - Date.now();
      if (ms <= 0) {
        deadline = Date.now() + IDLE_MS;
        idle.current();
      } else setLeft(ms);
    };
    const touch = () => {
      // Waking up after the deadline must wipe, not extend it.
      if (Date.now() < deadline) deadline = Date.now() + IDLE_MS;
      tick();
    };
    const events = ['pointerdown', 'keydown', 'input', 'drop'] as const;
    const timer = setInterval(tick, 1000);
    events.forEach((e) => window.addEventListener(e, touch, true));
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      events.forEach((e) => window.removeEventListener(e, touch, true));
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  const seconds = Math.ceil(left / 1000);
  return (
    <span className="hint tabular-nums" title="Everything is wiped when this reaches zero. Any activity restarts it.">
      <span className="max-sm:sr-only">Auto-wipe </span>
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
    </span>
  );
}

interface Input {
  text: string;
  /** Exact file content. Kept until the text is edited, because a text box normalizes line endings. */
  bytes?: Uint8Array;
}

function Session({ onActivity }: { onActivity: () => void }) {
  const [mode, setMode] = useState<Mode>('decrypt');
  const [input, setInput] = useState<Input>({ text: '' });
  const [override, setOverride] = useState<Format | 'auto'>('auto');
  const [keys, setKeys] = useState('');
  const [showKeys, setShowKeys] = useState(false);
  const [recipients, setRecipients] = useState('');
  const [regex, setRegex] = useState('');
  const [pair, setPair] = useState<{ identity: string; recipient: string }>();
  const [output, setOutput] = useState<{ bytes: Uint8Array; mode: Mode; format: Format }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Drops the result of a run when the page was wiped or an input changed meanwhile.
  const run = useRef(0);
  useEffect(() => () => void run.current++, []);

  const changed = () => {
    run.current++;
    setBusy(false);
    setOutput(undefined);
    setError('');
    onActivity();
  };

  const bytes = input.bytes ?? new TextEncoder().encode(input.text);
  const detected = bytes.length ? detectFormat(bytes, mode) : undefined;
  const format = override === 'auto' ? detected : override;
  const recipientError = recipients.trim() ? check(() => parseRecipients(recipients)) : '';
  const regexUsed = format !== 'age' && format !== 'binary';
  const regexError = regex && regexUsed ? check(() => compileRegex(regex)) : '';

  const load = async (file: File | undefined, use: (bytes: Uint8Array) => void) => {
    if (!file) return;
    changed();
    const id = run.current;
    if (file.size > MAX_FILE_BYTES) return setError('This file is larger than 10 MB.');
    try {
      const content = new Uint8Array(await file.arrayBuffer());
      if (id === run.current) use(content);
    } catch {
      if (id === run.current) setError('The file could not be read.');
    }
  };
  const loadInput = (file?: File) => load(file, (b) => setInput({ text: decodeUtf8(b) ?? '', bytes: b }));

  const submit = async () => {
    changed();
    const id = run.current;
    setBusy(true);
    try {
      const target = format ?? 'yaml';
      const result =
        mode === 'decrypt' ? await decrypt(bytes, target, keys) : new TextEncoder().encode(await encrypt(bytes, target, recipients, regex));
      if (id === run.current) setOutput({ bytes: result, mode, format: target });
    } catch (e) {
      if (id === run.current) setError(messageOf(e));
    } finally {
      if (id === run.current) setBusy(false);
    }
  };

  return (
    <div className="mt-4 space-y-8">
      <fieldset className="grid grid-cols-2 rounded-lg border border-control bg-card p-1">
        <legend className="sr-only">What do you want to do?</legend>
        {(['decrypt', 'encrypt'] as const).map((m) => (
          <label
            key={m}
            className="flex min-h-11 cursor-pointer items-center justify-center rounded-md font-semibold capitalize has-checked:bg-primary has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
          >
            <input
              type="radio"
              name="mode"
              className="sr-only"
              checked={mode === m}
              onChange={() => {
                changed();
                setMode(m);
                setOverride('auto');
              }}
            />
            {m}
          </label>
        ))}
      </fieldset>

      <section>
        <Row>
          <label htmlFor="input" className="font-semibold">
            {mode === 'decrypt' ? 'Encrypted file' : 'Text or file to encrypt'}
          </label>
          <FileButton label="Load file" describe="Load the file to process" onFile={loadInput} />
        </Row>
        <TextArea
          id="input"
          rows={10}
          value={input.text}
          placeholder={
            input.bytes && !input.text && input.bytes.length
              ? `Binary file loaded (${input.bytes.length} bytes)`
              : 'Paste here, or drop a file'
          }
          onChange={(e) => {
            changed();
            setInput({ text: e.target.value });
          }}
          onDrop={(e) => {
            if (!e.dataTransfer.files.length) return;
            e.preventDefault();
            void loadInput(e.dataTransfer.files[0]);
          }}
        />
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <label htmlFor="format" className="text-sm font-semibold">
            Format
          </label>
          <select
            id="format"
            className="field min-h-11 !w-auto text-sm"
            value={override}
            onChange={(e) => {
              changed();
              setOverride(e.target.value as Format | 'auto');
            }}
          >
            <option value="auto">Detect{detected ? `: ${FORMATS[detected].label}` : ' automatically'}</option>
            {Object.entries(FORMATS).map(([id, f]) => (
              <option key={id} value={id}>
                {f.label}
              </option>
            ))}
          </select>
        </div>
      </section>

      {mode === 'decrypt' ? (
        <section>
          <Row>
            <label htmlFor="keys" className="font-semibold">
              age private key
            </label>
            <div className="flex gap-2">
              <button type="button" className="btn" aria-pressed={showKeys} onClick={() => setShowKeys(!showKeys)}>
                {showKeys ? 'Hide' : 'Show'}
              </button>
              <FileButton
                label="Load keys.txt"
                describe="Load a keys.txt file"
                onFile={(f) =>
                  load(f, (b) => {
                    const text = decodeUtf8(b);
                    if (text === undefined) setError('The key file is not a text file.');
                    else setKeys(text);
                  })
                }
              />
            </div>
          </Row>
          <TextArea
            id="keys"
            rows={3}
            value={keys}
            masked={!showKeys}
            placeholder="AGE-SECRET-KEY-1..."
            aria-describedby="keys-hint"
            onChange={(e) => {
              changed();
              setKeys(e.target.value);
            }}
          />
          <p id="keys-hint" className="hint mt-1">
            One key per line. Lines that start with # are ignored.
          </p>
        </section>
      ) : (
        <>
          <section>
            <Row>
              <label htmlFor="recipients" className="font-semibold">
                Recipients (age public keys)
              </label>
              <button
                type="button"
                className="btn"
                onClick={async () => {
                  const id = run.current;
                  const created = await generateKeyPair();
                  if (id === run.current) setPair(created);
                }}
              >
                Generate key pair
              </button>
            </Row>
            <TextArea
              id="recipients"
              rows={3}
              value={recipients}
              placeholder="age1..."
              aria-describedby="recipients-hint"
              aria-invalid={!!recipientError}
              onChange={(e) => {
                changed();
                setRecipients(e.target.value);
              }}
            />
            <p id="recipients-hint" className={recipientError ? 'mt-1 text-sm text-danger' : 'hint mt-1'}>
              {recipientError || 'One key per line. Each of them will be able to decrypt the file.'}
            </p>
            {pair && (
              <KeyPair
                pair={pair}
                onUse={() => {
                  changed();
                  setRecipients([recipients.trim(), pair.recipient].filter(Boolean).join('\n'));
                }}
              />
            )}
          </section>
          {regexUsed && (
            <section>
              <label htmlFor="regex" className="mb-2 block font-semibold">
                encrypted_regex <span className="hint font-normal">(optional)</span>
              </label>
              <input
                id="regex"
                type="text"
                className="field code min-h-11"
                value={regex}
                placeholder="^(data|stringData)$"
                aria-describedby="regex-hint"
                aria-invalid={!!regexError}
                {...PRIVATE_FIELD}
                onChange={(e) => {
                  changed();
                  setRegex(e.target.value);
                }}
              />
              <p id="regex-hint" className={regexError ? 'mt-1 text-sm text-danger' : 'hint mt-1'}>
                {regexError ||
                  (regex
                    ? 'Only values under matching keys are encrypted. All other values and comments stay readable.'
                    : 'Without it, everything is encrypted except keys that end in _unencrypted.')}
              </p>
            </section>
          )}
        </>
      )}

      <section aria-live="polite">
        <button type="button" className="btn btn-primary w-full capitalize sm:w-auto sm:px-10" disabled={busy} onClick={submit}>
          {busy ? 'Working…' : mode}
        </button>
        {error && (
          <p role="alert" className="mt-4 rounded-md border border-danger px-3 py-2 text-danger">
            {error}
          </p>
        )}
        {output && <Output {...output} />}
      </section>
    </div>
  );
}

function Output({ bytes, mode, format }: { bytes: Uint8Array; mode: Mode; format: Format }) {
  const secret = mode === 'decrypt';
  const [shown, setShown] = useState(!secret);
  const text = decodeUtf8(bytes);

  const download = () => {
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = secret ? `decrypted.${FORMATS[format].ext}` : format === 'age' ? 'encrypted.age' : `encrypted.${format === 'binary' ? 'json' : FORMATS[format].ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="mt-6">
      <Row>
        <h2>{secret ? 'Decrypted content' : 'Encrypted file'}</h2>
        <div className="flex flex-wrap gap-2">
          {secret && text !== undefined && (
            <button type="button" className="btn" aria-pressed={shown} onClick={() => setShown(!shown)}>
              {shown ? 'Hide' : 'Reveal'}
            </button>
          )}
          {text !== undefined && <CopyButton text={text} />}
          <button type="button" className="btn" onClick={download}>
            Download
          </button>
        </div>
      </Row>
      {/* Plaintext stays out of the page until it is revealed. */}
      <pre tabIndex={0} aria-label={secret ? 'Decrypted content' : 'Encrypted file'} className="field code max-h-[32rem] overflow-auto">
        {text === undefined ? `Binary content, ${bytes.length} bytes. Download it to use it.` : shown ? text : '••••••••••••'}
      </pre>
      {secret && <p className="hint mt-1">The integrity check passed. The clipboard and downloaded files are outside this page's control: clear them yourself.</p>}
    </div>
  );
}

function KeyPair({ pair, onUse }: { pair: { identity: string; recipient: string }; onUse: () => void }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="mt-4 rounded-md border border-control p-4">
      <Row>
        <h2>New key pair</h2>
        <button type="button" className="btn" onClick={onUse}>
          Add as recipient
        </button>
      </Row>
      <dl className="space-y-3 text-sm">
        <div>
          <dt className="font-semibold">Public key</dt>
          <dd className="flex items-center justify-between gap-3">
            <span className="code break-all">{pair.recipient}</span>
            <CopyButton text={pair.recipient} describe="Copy public key" />
          </dd>
        </div>
        <div>
          <dt className="font-semibold">Private key</dt>
          <dd className="flex items-center justify-between gap-3">
            <span className="code break-all">{shown ? pair.identity : 'AGE-SECRET-KEY-1••••••••••••'}</span>
            <span className="flex gap-2">
              <button type="button" className="btn" aria-pressed={shown} aria-label={shown ? 'Hide private key' : 'Reveal private key'} onClick={() => setShown(!shown)}>
                {shown ? 'Hide' : 'Reveal'}
              </button>
              <CopyButton text={pair.identity} describe="Copy private key" />
            </span>
          </dd>
        </div>
      </dl>
      <p className="mt-3 text-sm">Save the private key now. This page forgets it, and without it the file cannot be decrypted.</p>
    </div>
  );
}

function CopyButton({ text, describe }: { text: string; describe?: string }) {
  const [state, setState] = useState('Copy');
  return (
    <button
      type="button"
      className="btn"
      aria-label={state === 'Copy' ? describe : undefined}
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => setState('Copied'),
          () => setState('Copy failed'),
        )
      }
      onBlur={() => setState('Copy')}
    >
      {state}
    </button>
  );
}

function FileButton({ label, describe, onFile }: { label: string; describe: string; onFile: (file?: File) => void }) {
  const picker = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="btn" onClick={() => picker.current?.click()}>
        {label}
      </button>
      <input
        ref={picker}
        type="file"
        hidden
        aria-label={describe}
        onChange={(e) => {
          onFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </>
  );
}

function TextArea({ masked, ...props }: ComponentProps<'textarea'> & { masked?: boolean; onDrop?: (e: DragEvent<HTMLTextAreaElement>) => void }) {
  return <textarea className={`field code block resize-y ${masked ? 'masked' : ''}`} {...PRIVATE_FIELD} {...props} />;
}

function Row({ children }: { children: ReactNode }) {
  return <div className="mb-2 flex flex-wrap items-center justify-between gap-2">{children}</div>;
}

function HowLocal() {
  return (
    <details className="mt-12 border-t border-line pt-4">
      <summary className="min-h-11 cursor-pointer font-semibold">How this stays local</summary>
      <div className="max-w-prose space-y-3">
        <p>Be certain with real secrets: load this page, go offline (airplane mode works), then enter your key. Everything still works. Wipe or close the tab before you reconnect.</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Encryption runs in this tab, with the official age library and your browser's own cryptography.</li>
          <li>The page's security policy blocks all connections to servers once it has loaded.</li>
          <li>It has no account, no cookies, no analytics, and writes nothing to browser storage.</li>
          <li>Wipe all, leaving the page, or 5 minutes without activity clears every field.</li>
        </ul>
        <p>
          It cannot protect you from a compromised device or from browser extensions that can read pages. You also trust whoever publishes this page, so for the most sensitive keys,{' '}
          <a href={REPOSITORY} target="_blank" rel="noopener noreferrer" className="font-semibold text-accent underline">
            build it from source
          </a>{' '}
          and run it yourself.
        </p>
      </div>
    </details>
  );
}
