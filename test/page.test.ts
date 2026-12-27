/**
 * Drives the built page in Chrome, with its security policy. The markup's expressions are not type-checked,
 * so any that Alpine refuses must fail here. Skipped when Chrome is not installed.
 *
 * @format
 */

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'
import { build, preview, type PreviewServer } from 'vite'
import {
    afterAll,
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
} from 'vitest'
import { FR } from '../src/fr'

const browser: Browser | undefined = await chromium
    .launch(
        process.env.CHROME_BIN
            ? { executablePath: process.env.CHROME_BIN }
            : { channel: 'chrome' }
    )
    .catch((e) => {
        if (process.env.REQUIRE_CHROME) throw e
        return undefined
    })

const markup = readFileSync(join(import.meta.dirname, '../index.html'), 'utf8')
const fixture = (name: string) =>
    readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8')

describe.skipIf(!browser)('page', { timeout: 30_000 }, () => {
    const outDir = mkdtempSync(join(tmpdir(), 'dekrypt-'))
    let server: PreviewServer
    let url: string
    let page: Page
    let problems: string[]
    let requests: string[]

    beforeAll(async () => {
        await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } })
        server = await preview({
            logLevel: 'error',
            build: { outDir },
            preview: { port: 0 },
        })
        url = server.resolvedUrls!.local[0]
        // A freshly installed Chrome can take over 10 seconds to show its first page, so spend that time here.
        const first = await browser!.newPage()
        await first.goto(url, { timeout: 45_000 })
        await first.close()
    }, 60_000)
    afterAll(async () => {
        await browser?.close()
        await server?.close()
        rmSync(outDir, { recursive: true, force: true })
    })

    beforeEach(async () => {
        page = await browser!.newPage()
        problems = []
        page.on('pageerror', (e) => problems.push(e.message))
        page.on('console', (m) => problems.push(m.text()))
        await page.clock.install()
        // On a slow machine the network can look idle while the script starts, before the fonts are requested.
        await page.goto(url, { waitUntil: 'load' })
        await page.waitForLoadState('networkidle')
        requests = []
        page.on(
            'request',
            (r) => void (r.url().startsWith('blob:') || requests.push(r.url()))
        )
    }, 30_000)
    // Nothing reported, requested or stored, whatever the test did.
    afterEach(async () => {
        const stored = await page.evaluate(async () => [
            localStorage.length,
            sessionStorage.length,
            document.cookie,
            (await indexedDB.databases()).length,
        ])
        await page.close()
        expect({ problems, requests, stored }).toEqual({
            problems: [],
            requests: [],
            stored: [0, 0, '', 0],
        })
    })

    const button = (name: string) =>
        page.getByRole('button', { name, exact: true })
    const output = () => page.locator('pre')
    const mode = (name: string) =>
        page
            .locator('label', { hasText: new RegExp(`^\\s*${name}\\s*$`) })
            .click()
    /** Creates the selected kind of key, then reads it as a person would copy it. */
    const createKey = async (privateFile: string) => {
        await button('generate').click()
        await button(`Download ${privateFile}`).waitFor()
        await button('Reveal private key').click()
        return {
            privateKey: (await output().nth(0).textContent())!,
            publicKey: (await output().nth(1).textContent())!,
        }
    }
    const decryptFixture = async () => {
        await mode('decrypt')
        await page.fill('#input', fixture('example.enc.yaml'))
        await page.fill('#keys', fixture('keys.txt'))
        await page.locator('section[aria-live] button').first().click()
        await output().waitFor()
    }

    it('encrypts with a generated key, then decrypts', async () => {
        await page.selectOption('#key-type', 'age')
        const age = await createKey('keys.txt')
        expect(age.privateKey).toMatch(/^AGE-SECRET-KEY-1/)
        await page.selectOption('#key-type', 'rsa')
        const rsa = await createKey('rsa-private.pem')
        await mode('encrypt')
        await page.fill('#input', 'password: page-secret\n')
        await expect
            .poll(() => page.locator('#format option').first().textContent())
            .toBe('Detect: SOPS YAML')
        await page.fill('#recipients', 'nope')
        await expect
            .poll(() => page.getAttribute('#recipients', 'aria-invalid'))
            .toBe('true')
        await page.fill('#recipients', age.publicKey + rsa.publicKey)
        await expect
            .poll(() => page.getAttribute('#recipients', 'aria-invalid'))
            .toBeNull()
        await page.fill('#regex', '(')
        await expect
            .poll(() => page.getAttribute('#regex', 'aria-invalid'))
            .toBe('true')
        await page.fill('#regex', '')
        await button('encrypt').click()
        const encrypted = (await output().textContent())!
        expect(encrypted).toContain('ENC[AES256_GCM')
        expect(encrypted).not.toContain('page-secret')

        await mode('decrypt')
        expect(await output().count()).toBe(0)
        await page.fill('#input', encrypted)
        await page.fill('#keys', rsa.privateKey)
        await button('decrypt').click()
        await output().waitFor()
        expect(await page.content()).not.toContain('page-secret')
        await button('Reveal').click()
        expect(await output().textContent()).toBe('password: page-secret\n')
    })

    it('uses a post-quantum key, but not with other keys', async () => {
        await page.selectOption('#key-type', 'age')
        const age = await createKey('keys.txt')
        await page.selectOption('#age-format', 'pq')
        const pq = await createKey('keys-pq.txt')
        await mode('encrypt')
        await page.fill('#input', 'password: page-secret\n')
        await page.fill('#recipients', pq.publicKey)
        await button('encrypt').click()
        const encrypted = (await output().textContent())!
        expect(encrypted).toContain('recipient: age1pq1')
        await page.fill('#recipients', pq.publicKey + age.publicKey)
        await expect
            .poll(() => page.locator('#recipients-hint').textContent())
            .toContain('Do not mix')
        await mode('decrypt')
        await page.fill('#input', encrypted)
        await page.fill('#keys', pq.privateKey)
        await button('decrypt').click()
        await button('Reveal').click()
        expect(await output().textContent()).toBe('password: page-secret\n')
    })

    it('loads files, downloads the result and reports errors', async () => {
        const upload = (label: string, name: string) =>
            page
                .getByLabel(label)
                .setInputFiles(join(import.meta.dirname, 'fixtures', name))
        await mode('decrypt')
        await upload('Load the file to process', 'plain-age-binary.enc.age')
        await expect
            .poll(() => page.getAttribute('#input', 'placeholder'))
            .toMatch(/^Binary file loaded/)
        await button('decrypt').click()
        await page.getByRole('alert').waitFor()
        await upload('Load a private key file', 'keys.txt')
        await expect.poll(() => page.getByRole('alert').count()).toBe(0)
        await expect
            .poll(() => page.inputValue('#keys'))
            .toContain('AGE-SECRET-KEY-')
        await button('decrypt').click()
        const [download] = await Promise.all([
            page.waitForEvent('download'),
            button('Download').click(),
        ])
        expect(download.suggestedFilename()).toBe('decrypted.txt')
        expect(readFileSync(await download.path(), 'utf8')).toContain(
            'fixture-secret'
        )
    })

    it('creates an RSA key pair that OpenSSL can sign and verify with', async () => {
        await mode('keys')
        await page.selectOption('#rsa-bits', '2048')
        await button('generate').click()
        const dir = mkdtempSync(join(tmpdir(), 'dekrypt-rsa-'))
        try {
            const [priv, pub, message, signature] = [
                'rsa-private.pem',
                'rsa-public.pem',
                'message',
                'signature',
            ].map((name) => join(dir, name))
            for (const path of [priv, pub]) {
                const [download] = await Promise.all([
                    page.waitForEvent('download'),
                    button(`Download ${basename(path)}`).click(),
                ])
                expect(download.suggestedFilename()).toBe(basename(path))
                await download.saveAs(path)
            }
            writeFileSync(message, 'signed')
            const openssl = (...args: string[]) =>
                execFileSync('openssl', args, { encoding: 'utf8' })
            expect(openssl('pkey', '-in', priv, '-check', '-noout')).toContain(
                'Key is valid'
            )
            expect(
                openssl('pkey', '-in', pub, '-pubin', '-text', '-noout')
            ).toContain('2048 bit')
            for (const padding of ['pkcs1', 'pss']) {
                const options = [
                    '-sha256',
                    '-sigopt',
                    `rsa_padding_mode:${padding}`,
                ]
                openssl(
                    'dgst',
                    ...options,
                    '-sign',
                    priv,
                    '-out',
                    signature,
                    message
                )
                expect(
                    openssl(
                        'dgst',
                        ...options,
                        '-verify',
                        pub,
                        '-signature',
                        signature,
                        message
                    )
                ).toContain('Verified OK')
            }

            const secret = readFileSync(priv, 'utf8').split('\n')[1]
            expect(await page.content()).not.toContain(secret)
            await button('Reveal private key').click()
            expect(await output().first().textContent()).toBe(
                readFileSync(priv, 'utf8')
            )
            await button('Wipe all').click()
            await expect.poll(() => output().count()).toBe(0)
            expect(await page.content()).not.toContain(secret)
        } finally {
            rmSync(dir, { recursive: true, force: true })
        }
    })

    it('creates a GPG key pair that GnuPG can sign and verify with', async () => {
        await mode('keys')
        await page.selectOption('#rsa-format', 'gpg')
        await page.selectOption('#rsa-bits', '2048')
        await page.fill('#gpg-name', 'Zoé Test')
        await page.fill('#gpg-email', 'wrong')
        await button('generate').click()
        expect(await page.getByRole('alert').textContent()).toContain('email')
        await page.fill('#gpg-email', 'zoe@example.com')
        await button('generate').click()
        const homes = ['signer', 'verifier'].map(() =>
            mkdtempSync(join(tmpdir(), 'dekrypt-gpg-'))
        )
        const gpg = (home: string, ...args: string[]) =>
            execFileSync(
                'gpg',
                ['--homedir', home, '--batch', '--status-fd', '1', ...args],
                { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
            )
        try {
            const [signer, verifier] = homes
            const [message, signature] = ['message', 'signature'].map((name) =>
                join(signer, name)
            )
            for (const [home, name] of [
                [signer, 'gpg-private.asc'],
                [verifier, 'gpg-public.asc'],
            ]) {
                const [download] = await Promise.all([
                    page.waitForEvent('download'),
                    button(`Download ${name}`).click(),
                ])
                await download.saveAs(join(home, name))
                gpg(home, '--import', join(home, name))
            }
            expect(gpg(signer, '--list-secret-keys', '--with-colons')).toMatch(
                /^sec:[^:]*:2048:1:.*:(?=[^:]*S)(?=[^:]*E)[a-zA-Z]+:/m
            )
            writeFileSync(message, 'signed')
            gpg(signer, '--output', signature, '--detach-sign', message)
            expect(gpg(verifier, '--verify', signature, message)).toMatch(
                /GOODSIG \w+ Zoé Test <zoe@example.com>/
            )
        } finally {
            for (const home of homes) {
                try {
                    execFileSync('gpgconf', [
                        '--homedir',
                        home,
                        '--kill',
                        'all',
                    ])
                } finally {
                    rmSync(home, { recursive: true, force: true })
                }
            }
        }
    })

    const wipes: Record<string, () => Promise<unknown>> = {
        'on demand': () => button('Wipe all').click(),
        'after 5 minutes without activity': () =>
            page.clock.runFor(5 * 60_000 + 1000),
        // Read back in the next microtask: the browser may freeze the page right after this event.
        'when leaving the page': async () =>
            expect(
                await page.evaluate(async () => {
                    window.dispatchEvent(new PageTransitionEvent('pagehide'))
                    await Promise.resolve()
                    return (
                        (document.querySelector<HTMLTextAreaElement>('#keys')
                            ?.value ?? '') +
                        (document.querySelector('pre')?.textContent ?? '')
                    )
                })
            ).toBe(''),
    }
    it.each(Object.keys(wipes))('wipes everything %s', async (name) => {
        await decryptFixture()
        await button('Reveal').click()
        expect(await output().textContent()).toContain('fixture-secret')
        await wipes[name]()
        await expect.poll(() => output().count()).toBe(0)
        await mode('decrypt')
        expect([
            await page.inputValue('#input'),
            await page.inputValue('#keys'),
        ]).toEqual(['', ''])
        expect(await page.content()).not.toContain('fixture-secret')
    })

    it('has a French translation for all the text marked in the page', async () => {
        const marked = await page.evaluate((html) => {
            const found: string[] = []
            const visit = (root: ParentNode) => {
                for (const el of root.querySelectorAll('*')) {
                    for (const { name } of el.attributes)
                        if (/^x-t(:|$)/.test(name))
                            found.push(
                                (name === 'x-t'
                                    ? el.textContent!
                                    : el.getAttribute(name.slice(4))!
                                )
                                    .trim()
                                    .replace(/\s+/g, ' ')
                            )
                    if (el instanceof HTMLTemplateElement) visit(el.content)
                }
            }
            visit(new DOMParser().parseFromString(html, 'text/html'))
            return found
        }, markup)
        const literals = [...markup.matchAll(/\$t\(([^"]*)/g)].flatMap(
            ([, call]) =>
                [...call.matchAll(/(?:^|[?:|] )'([^']+)'/g)].map((m) => m[1])
        )
        expect(marked.length).toBeGreaterThan(50)
        expect(literals.length).toBeGreaterThan(10)
        expect(
            [...marked, ...literals].filter((text) => !Object.hasOwn(FR, text))
        ).toEqual([])
    })

    it('follows the browser language, and switches without losing anything', async () => {
        const requested = requests
        await page.close()
        page = await browser!.newPage({ locale: 'fr-CA' })
        page.on('pageerror', (e) => problems.push(e.message))
        page.on('console', (m) => problems.push(m.text()))
        await page.goto(url)
        page.on('request', (r) => void requested.push(r.url()))
        const lang = () => page.getAttribute('html', 'lang')
        expect(await lang()).toBe('fr-FR')
        await mode('chiffrer')
        await page.fill('#input', 'a: 1\n')
        await page.fill('#recipients', 'nope')
        await expect
            .poll(() => page.locator('#recipients-hint').textContent())
            .toContain('Le destinataire 1 n’est pas')
        await button('chiffrer').click()
        expect(await page.getByRole('alert').textContent()).toContain(
            'Le destinataire 1 n’est pas'
        )
        const flags = () =>
            page
                .locator('header img.flag')
                .evaluateAll((all) =>
                    all.map((img) =>
                        (img as HTMLImageElement).checkVisibility()
                    )
                )
        expect(await flags()).toEqual([false, true])
        await button('EN, English version').click()
        await expect.poll(flags).toEqual([true, false])
        expect(await lang()).toBe('en-GB')
        expect(await page.getByRole('alert').textContent()).toContain(
            'Recipient 1 is not'
        )
        expect(await page.locator('#recipients-hint').textContent()).toContain(
            'Recipient 1 is not'
        )
        expect(await page.inputValue('#input')).toBe('a: 1\n')
        await button('FR, version française').click()
        await button('Tout effacer').click()
        expect(await page.getByRole('status').textContent()).toBe(
            'Tout a été effacé.'
        )
    })

    it.each([320, 390, 768, 1440])(
        'aligns the header with the footer, and keeps the wipe bar below it, at %i pixels',
        async (width) => {
            await page.setViewportSize({ width, height: 500 })
            await mode('encrypt')
            await page.evaluate(() => scrollTo(0, 300))
            const at = await page.evaluate(() => {
                const inner = (selector: string) => {
                    const el = document.querySelector(selector)!
                    const { left, right } = el.getBoundingClientRect()
                    const { paddingLeft, paddingRight } = getComputedStyle(el)
                    return [
                        left + parseFloat(paddingLeft),
                        right - parseFloat(paddingRight),
                    ]
                }
                const header = document.querySelector('header')!
                return {
                    header: inner('header > div'),
                    footer: inner('footer > div'),
                    overflow: document.documentElement.scrollWidth - innerWidth,
                    scrolled: scrollY,
                    gap:
                        header.nextElementSibling!.getBoundingClientRect().top -
                        header.getBoundingClientRect().bottom,
                }
            })
            expect(at.header).toEqual(at.footer)
            expect(at.overflow).toBeLessThanOrEqual(0)
            // The browser may scroll further while the section is being drawn.
            expect(at.scrolled).toBeGreaterThanOrEqual(300)
            // Tucked under the header's border, so nothing shows between them.
            expect(at.gap).toBe(-1)
        }
    )

    it('turns the countdown red in the last 30 seconds, until there is activity', async () => {
        const red = page.locator('.text-danger[x-text=countdown]')
        await page.clock.runFor(4 * 60_000)
        expect(await red.count()).toBe(0)
        await page.clock.runFor(31_000)
        await expect.poll(() => red.textContent()).toMatch(/^0:(29|30)$/)
        await page.keyboard.press('Shift')
        await expect.poll(() => red.count()).toBe(0)
    })

    it('types the places in the footer', async () => {
        const line = page.locator('footer [x-data=typewriter]')
        await page.clock.runFor(1000)
        await expect.poll(() => line.textContent()).toContain('in Tours')
        await page.clock.runFor(4000)
        await expect.poll(() => line.textContent()).toContain('in Bristol')
    })

    it('refuses to run inside another page', async () => {
        await page.route('**/frame.html', (route) =>
            route.fulfill({
                contentType: 'text/html',
                body: '<link rel="icon" href="data:,"><iframe src="/"></iframe>',
            })
        )
        await page.goto(`${url}frame.html`)
        const body = page.frameLocator('iframe').locator('body')
        await expect
            .poll(() => body.textContent())
            .toBe('deKrypt does not run inside another page. Open it directly.')
        requests = []
    })
})
