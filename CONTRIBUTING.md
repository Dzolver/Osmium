# Contributing to Nebulore

Thanks for helping! Nebulore is published under **AGPL-3.0-only**. Please read the terms below before you send a pull request.

## Terms for contributions

Nebulore may also be offered under other licenses, for example in app stores whose rules don't fit the AGPL. For that, Soul Render Studios (the maintainer of this project) needs your permission for the parts you write. By sending a contribution you agree that:

1. You wrote it, or have the right to give it under these terms. If your employer has rights to your work, they agree too.
2. You keep your copyright. You may use your contribution for anything else.
3. It is published here under AGPL-3.0-only.
4. You also give Soul Render Studios a permanent, worldwide, free and non-exclusive right to use, change, publish and sell it as part of Nebulore and to license it to others under any terms, closed ones included, and the same for patents of yours that it needs.
5. You name anything in it that isn't yours, with its source and license. Don't add code under the GPL, AGPL or LGPL, or art, fonts and stamps without a license that allows selling them. Never copy or trace the work of another app.

Write this line in your pull request; without it, it can't be merged:

> I have read the terms for contributions in CONTRIBUTING.md and agree to them.

## Getting started

```bash
npm install
npm run dev
```

After adding or removing a package, run `npm run licenses` and commit `THIRD-PARTY-NOTICES.txt`.

Before opening a pull request:

```bash
npm run typecheck
npm test
npm run secrets:scan
```

## Guidelines

- **Security first.** Any HTML built from note content must go through `sanitizeRenderedHtml`. New privileged IPC handlers use `secureHandle`. Read [docs/SECURITY-MODEL.md](docs/SECURITY-MODEL.md).
- **Keep vaults portable.** Notes stay plain Markdown; Nebulore-specific data lives in `.osmium/`.
- **Exposing a feature to Claude?** Add a tool in `src/main/mcp/mcpTools.ts` that calls existing services through `McpRuntime` (never the filesystem directly), choose the right permission tier, and add a case to `tests/mcpEndToEnd.test.ts`.
- **Release notes.** User-visible changes get a line in `src/shared/changelog.ts`.
- **Never commit secrets** — keys live in `.secrets/` (git-ignored).

## Reporting bugs

Open an issue with your OS, Nebulore version (Settings → Updates), steps to reproduce, and what you expected.
