// Builds release/Nebulore-<version>.mcpb (Claude Desktop one-click extension) from the compiled shim.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(await fs.readFile(path.join(rootDir, 'package.json'), 'utf-8'));
const shim = path.join(rootDir, 'dist-electron', 'osmium-mcp-shim.js');
await fs.access(shim).catch(() => {
  throw new Error('dist-electron/osmium-mcp-shim.js missing — run `npm run build` first.');
});

const tmp = path.join(os.tmpdir(), `osmium-mcpb-${process.pid}.cjs`);
await esbuild.build({
  entryPoints: [path.join(rootDir, 'src/main/mcp/mcpBundle.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: tmp,
  logLevel: 'silent',
});
const { buildMcpb } = createRequire(import.meta.url)(tmp);
await fs.rm(tmp, { force: true });

const outDir = path.join(rootDir, 'release');
await fs.mkdir(outDir, { recursive: true });
const out = await buildMcpb({
  shimSourcePath: shim,
  iconPath: path.join(rootDir, 'build', 'icon.png'),
  noticesPath: path.join(rootDir, 'THIRD-PARTY-NOTICES.txt'),
  version: pkg.version,
  outPath: path.join(outDir, `Nebulore-${pkg.version}.mcpb`),
});
console.log(`Built ${path.relative(rootDir, out)}`);
