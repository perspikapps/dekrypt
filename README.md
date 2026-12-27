<!-- @format -->

# deKrypt

Create keys, and encrypt and decrypt [SOPS](https://github.com/getsops/sops), [age](https://age-encryption.org) and GPG files in your browser. Nothing is sent, nothing is stored.

**Open it: https://perspikapps.github.io/dekrypt/**

With real secrets, load the page, go offline, then enter your key.

## What it handles

- SOPS files in YAML, JSON, dotenv and binary form, with age, RSA and GPG keys, alone or together.
- age files, armored or binary, with age and RSA keys.
- GPG messages, armored or binary, with GPG keys.
- The `encrypted_regex`, `unencrypted_regex`, `encrypted_suffix`, `unencrypted_suffix` and `mac_only_encrypted` settings when decrypting. `encrypted_regex` when encrypting.

## Keys

| Type              | Created as                                           | Accepted                         | Signs             | Encrypts  |
| ----------------- | ---------------------------------------------------- | -------------------------------- | ----------------- | --------- |
| age               | `age1...`                                            | `age1...`                        | no                | SOPS, age |
| age, post-quantum | `age1pq1...`                                         | `age1pq1...`                     | no                | SOPS, age |
| RSA, PEM          | PKCS#8 and SPKI, plus the SSH form of the public key | also `ssh-rsa ...` public keys   | yes, with OpenSSL | SOPS, age |
| RSA, GPG          | signing key with an encryption subkey                | any GPG key without a passphrase | yes, with GnuPG   | SOPS, GPG |

RSA keys have 2048, 3072 or 4096 bits. New keys have no passphrase, and GPG keys have no expiry date: `gpg --edit-key` can add both.

Post-quantum keys need `sops` 3.12 or `age` 1.3, or later. A file cannot mix them with other keys, because that would remove the protection.

SOPS and age take RSA keys as SSH keys. Outside this page, use the `ssh-rsa ...` form as the recipient, and give the private key to `sops` with `SOPS_AGE_SSH_PRIVATE_KEY_FILE` or to `age` with `-i`.

It refuses, with a message, what it cannot do correctly: cloud KMS keys only, Shamir key groups, comment rules, INI files, YAML custom tags.

## Good to know

- YAML is reformatted, as the `sops` command does. Anchors are expanded.
- With `encrypted_regex`, only values under matching keys are encrypted. Comments elsewhere stay readable, even next to an encrypted value.
- Comments are not covered by the SOPS integrity check. This is how the SOPS format works.
- Decrypted content and keys are cleared by **Wipe all**, when you leave the page, and after 5 minutes without activity. JavaScript cannot guarantee that the browser erased its memory.

## Languages

British English and French. The page follows the browser's language, and the **EN** / **FR** button switches it until the page is closed: it stores nothing, so it cannot remember the choice.

The English text is in the code, with `x-t` on the elements to translate, and the French is in `src/fr.ts`. The build or the tests fail when a translation is missing.

## Run it yourself

Needs Node.js 22 or later.

```sh
npm ci
npm run build
npm run preview
```

## How it is built

One static page: the markup is in `index.html`, styled with [Tailwind CSS](https://tailwindcss.com), and its behavior is in `src/app.ts`, with [Alpine.js](https://alpinejs.dev). It uses Alpine's CSP build, because the standard one needs `unsafe-eval`, which the page's security policy blocks. That build accepts only simple expressions in the markup, so anything longer belongs in `src/app.ts`.

GPG support comes from [OpenPGP.js](https://openpgpjs.org), which is under the LGPL 3.0 or later.

## Tests

`npm test` runs the unit tests. When `sops` is on the `PATH`, it also encrypts with each tool and decrypts with the other, on fixed files and on generated YAML. The same goes for `age` and `gpg`. `SOPS_FUZZ=1000 npm test` generates more. When Chrome is installed, or `CHROME_BIN` points to a Chromium, it also builds the page and drives it.

Any file with `.enc` in its name in `test/fixtures` is decrypted with `test/fixtures/keys.txt`, and must contain the text `fixture-secret`. The keys there are public, so never use them for anything else.

## Contributing

Open the repository in its [dev container](https://containers.dev): it brings Node.js, `sops`, `age` and the git tooling from [tomgrv/devcontainer-features](https://github.com/tomgrv/devcontainer-features).

- `develop` takes the ongoing work: open pull requests against it, with a [Conventional Commits](https://www.conventionalcommits.org) title.
- `main` is what is published. Do not push to it: run the **Release Prod** workflow, which merges `develop` into `main`, tags the version and publishes the page.

## Branding

The logo, colors and fonts come from [perspikapps.github.io](https://github.com/perspikapps/perspikapps.github.io). They are not covered by the MIT license of the code: the Perspikapps and Alaudida logos and the Octarine font keep their own terms. Manrope is under the SIL Open Font License.
