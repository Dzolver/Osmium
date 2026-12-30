# Security Policy

## Reporting a vulnerability

Please **do not** open a public issue for security problems.

Use GitHub's private reporting: **Security → Report a vulnerability** on
https://github.com/Dzolver/Osmium/security/advisories/new

Include the Nebulore version, OS, steps to reproduce and impact. You'll get an acknowledgement within 7 days. Please allow time for a fix to ship before disclosing publicly.

## Supported versions

Only the latest release receives security fixes. Nebulore updates itself automatically; every update is signed and verified before it runs.

## Scope

In scope: code execution from vault content or sync peers, bypassing update signature verification, escaping the vault folder, unauthorised access to the local MCP bridge, leaking the identity key.

See [docs/SECURITY-MODEL.md](docs/SECURITY-MODEL.md) for the threat model and known gaps.
