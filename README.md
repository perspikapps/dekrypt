# deKrypt

Encrypt and decrypt [SOPS](https://github.com/getsops/sops) files and [age](https://age-encryption.org) text in your browser. Nothing is sent, nothing is stored.

**Open it: https://perspikapps.github.io/deKrypt/**

With real secrets, load the page, go offline, then enter your key.

## What it handles

- SOPS files in YAML, JSON, dotenv and binary form, with age keys (`age1...` and post-quantum `age1pq1...`).
- Plain age files, armored or binary.
- The `encrypted_regex`, `unencrypted_regex`, `encrypted_suffix`, `unencrypted_suffix` and `mac_only_encrypted` settings when decrypting. `encrypted_regex` when encrypting.

It refuses, with a message, what it cannot do correctly: PGP or cloud KMS keys only, Shamir key groups, comment rules, INI files, YAML custom tags.

## Good to know

- YAML is reformatted, as the `sops` command does. Anchors are expanded.
- With `encrypted_regex`, only values under matching keys are encrypted. Comments elsewhere stay readable, even next to an encrypted value.
- Comments are not covered by the SOPS integrity check. This is how the SOPS format works.
- Decrypted content and keys are cleared by **Wipe all**, when you leave the page, and after 5 minutes without activity. JavaScript cannot guarantee that the browser erased its memory.

## Run it yourself

Needs Node.js 22 or later.

```sh
npm ci
npm run build
npm run preview
```

## Tests

`npm test` runs the unit tests. When `sops` is on the `PATH`, it also encrypts with each tool and decrypts with the other, on fixed files and on generated YAML. `SOPS_FUZZ=1000 npm test` generates more.

Any file with `.enc` in its name in `test/fixtures` is decrypted with `test/fixtures/keys.txt`, and must contain the text `fixture-secret`. The keys there are public, so never use them for anything else.

## Branding

The logo, colors and fonts come from [perspikapps.github.io](https://github.com/perspikapps/perspikapps.github.io). They are not covered by the MIT license of the code: the Perspikapps and Alaudida logos and the Octarine font keep their own terms. Manrope is under the SIL Open Font License.
