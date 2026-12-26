/**
 * Drives the built page in Chrome, with its security policy. The markup's expressions are not type-checked,
 * so any that Alpine refuses must fail here. Skipped when Chrome is not installed.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { build, preview, type PreviewServer } from 'vite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const browser: Browser | undefined = await chromium
  .launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: 'chrome' })
  .catch((e) => {
    if (process.env.REQUIRE_CHROME) throw e;
    return undefined;
  });

const fixture = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8');

describe.skipIf(!browser)('page', { timeout: 30_000 }, () => {
  const outDir = mkdtempSync(join(tmpdir(), 'dekrypt-'));
  let server: PreviewServer;
  let url: string;
  let page: Page;
  let problems: string[];
  let requests: string[];

  beforeAll(async () => {
    await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } });
    server = await preview({ logLevel: 'error', build: { outDir }, preview: { port: 0 } });
    url = server.resolvedUrls!.local[0];
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
    await server?.close();
    rmSync(outDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    page = await browser!.newPage();
    problems = [];
    page.on('pageerror', (e) => problems.push(e.message));
    page.on('console', (m) => problems.push(m.text()));
    await page.clock.install();
    await page.goto(url, { waitUntil: 'networkidle' });
    requests = [];
    page.on('request', (r) => void (r.url().startsWith('blob:') || requests.push(r.url())));
  });
  // Nothing reported, requested or stored, whatever the test did.
  afterEach(async () => {
    const stored = await page.evaluate(async () => [localStorage.length, sessionStorage.length, document.cookie, (await indexedDB.databases()).length]);
    await page.close();
    expect({ problems, requests, stored }).toEqual({ problems: [], requests: [], stored: [0, 0, '', 0] });
  });

  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const output = () => page.locator('pre');
  const mode = (name: string) => page.locator('label', { hasText: new RegExp(`^\\s*${name}\\s*$`) }).click();
  const decryptFixture = async () => {
    await page.fill('#input', fixture('example.enc.yaml'));
    await page.fill('#keys', fixture('keys.txt'));
    await page.locator('section[aria-live] button').first().click();
    await output().waitFor();
  };

  it('encrypts with a generated key, then decrypts', async () => {
    await mode('encrypt');
    await page.fill('#input', 'password: page-secret\n');
    await expect.poll(() => page.locator('#format option').first().textContent()).toBe('Detect: SOPS YAML');
    await button('Generate key pair').click();
    await button('Reveal private key').click();
    const key = (await page.locator('dd span.code').nth(1).textContent())!;
    expect(key).toMatch(/^AGE-SECRET-KEY-1/);
    await button('Add as recipient').click();
    await page.fill('#regex', '(');
    await expect.poll(() => page.getAttribute('#regex', 'aria-invalid')).toBe('true');
    await page.fill('#regex', '');
    await button('encrypt').click();
    const encrypted = (await output().textContent())!;
    expect(encrypted).toContain('ENC[AES256_GCM');
    expect(encrypted).not.toContain('page-secret');

    await mode('decrypt');
    expect(await output().count()).toBe(0);
    await page.fill('#input', encrypted);
    await page.fill('#keys', key);
    await button('decrypt').click();
    await output().waitFor();
    expect(await page.content()).not.toContain('page-secret');
    await button('Reveal').click();
    expect(await output().textContent()).toBe('password: page-secret\n');
  });

  it('loads files, downloads the result and reports errors', async () => {
    const upload = (label: string, name: string) => page.getByLabel(label).setInputFiles(join(import.meta.dirname, 'fixtures', name));
    await upload('Load the file to process', 'plain-age-binary.enc.age');
    await expect.poll(() => page.getAttribute('#input', 'placeholder')).toMatch(/^Binary file loaded/);
    await button('decrypt').click();
    await page.getByRole('alert').waitFor();
    await upload('Load a keys.txt file', 'keys.txt');
    await expect.poll(() => page.getByRole('alert').count()).toBe(0);
    await expect.poll(() => page.inputValue('#keys')).toContain('AGE-SECRET-KEY-');
    await button('decrypt').click();
    const [download] = await Promise.all([page.waitForEvent('download'), button('Download').click()]);
    expect(download.suggestedFilename()).toBe('decrypted.txt');
    expect(readFileSync(await download.path(), 'utf8')).toContain('fixture-secret');
  });

  const wipes: Record<string, () => Promise<unknown>> = {
    'on demand': () => button('Wipe all').click(),
    'after 5 minutes without activity': () => page.clock.runFor(5 * 60_000 + 1000),
    // Read back in the next microtask: the browser may freeze the page right after this event.
    'when leaving the page': async () =>
      expect(
        await page.evaluate(async () => {
          window.dispatchEvent(new PageTransitionEvent('pagehide'));
          await Promise.resolve();
          return document.querySelector<HTMLTextAreaElement>('#keys')!.value + (document.querySelector('pre')?.textContent ?? '');
        }),
      ).toBe(''),
  };
  it.each(Object.keys(wipes))('wipes everything %s', async (name) => {
    await decryptFixture();
    await button('Reveal').click();
    expect(await output().textContent()).toContain('fixture-secret');
    await wipes[name]();
    await expect.poll(() => output().count()).toBe(0);
    expect([await page.inputValue('#input'), await page.inputValue('#keys')]).toEqual(['', '']);
    expect(await page.content()).not.toContain('fixture-secret');
  });

  it('refuses to run inside another page', async () => {
    await page.route('**/frame.html', (route) => route.fulfill({ contentType: 'text/html', body: '<link rel="icon" href="data:,"><iframe src="/"></iframe>' }));
    await page.goto(`${url}frame.html`);
    const body = page.frameLocator('iframe').locator('body');
    await expect.poll(() => body.textContent()).toBe('deKrypt does not run inside another page. Open it directly.');
    requests = [];
  });
});
