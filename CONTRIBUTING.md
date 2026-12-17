# Contributing to Osmium

Thanks for helping! Osmium is licensed under **AGPL-3.0-only**; by contributing you agree your contribution is released under that license.

## Getting started

```bash
npm install
npm run dev
```

Before opening a pull request:

```bash
npm run typecheck
npm test
npm run secrets:scan
```

## Guidelines

- **Security first.** Any HTML built from note content must go through `sanitizeRenderedHtml`. New privileged IPC handlers use `secureHandle`. Read [docs/SECURITY-MODEL.md](docs/SECURITY-MODEL.md).
- **Keep vaults portable.** Notes stay plain Markdown; Osmium-specific data lives in `.osmium/`.
- **Exposing a feature to Claude?** Add a tool in `src/main/mcp/mcpTools.ts` that calls existing services through `McpRuntime` (never the filesystem directly), choose the right permission tier, and add a case to `tests/mcpEndToEnd.test.ts`.
- **Release notes.** User-visible changes get a line in `src/shared/changelog.ts`.
- **Never commit secrets** — keys live in `.secrets/` (git-ignored).

## Reporting bugs

Open an issue with your OS, Osmium version (Settings → Updates), steps to reproduce, and what you expected.
