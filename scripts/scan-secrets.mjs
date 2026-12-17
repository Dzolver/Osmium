// Lightweight pre-push secret scan over git-tracked (or staged) files. CI also runs gitleaks.
// Usage: node scripts/scan-secrets.mjs   (exits 1 if anything suspicious is found)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const RULES = [
  ['Private key block', /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/],
  ['GitHub token', /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{60,}\b/],
  ['Anthropic API key', /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ['OpenAI-style key', /\bsk-(?:proj-)?[A-Za-z0-9]{32,}\b/],
  ['AWS access key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Slack token', /\bxox[abposr]-[A-Za-z0-9-]{10,}/],
  ['Stripe live key', /\b[rs]k_live_[A-Za-z0-9]{20,}/],
  ['Generic assignment', /\b(?:api[_-]?key|secret|password|passwd|access[_-]?token)\s*[:=]\s*["'][A-Za-z0-9_\-+/=]{16,}["']/i],
];
const SKIP = /(^|\/)(package-lock\.json|LICENSE|node_modules\/|build\/models\/)|\.(png|ico|onnx|zip|exe|woff2?)$/;
const FORBIDDEN_PATHS = /(^|\/)(\.secrets\/|\.env($|\.)|.*\.(key|pem|p12|pfx)$|osmium-app\.json$|mcp-endpoint\.json$)/;

const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { encoding: 'utf-8' })
  .split('\n')
  .filter(Boolean);
const problems = [];
for (const f of files) {
  if (FORBIDDEN_PATHS.test(f) && !f.endsWith('.env.example')) problems.push(`${f}: file type must never be committed`);
  if (SKIP.test(f) || !fs.existsSync(f)) continue;
  const text = fs.readFileSync(f, 'utf-8');
  text.split('\n').forEach((line, i) => {
    for (const [name, re] of RULES) {
      if (re.test(line) && !/scan-secrets|example|placeholder/i.test(line)) {
        problems.push(`${f}:${i + 1}: possible ${name}`);
      }
    }
  });
}
if (problems.length) {
  console.error(`✖ Potential secrets found:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`✓ No secrets found in ${files.length} files.`);
