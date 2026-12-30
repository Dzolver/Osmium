import esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const sharedOptions = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  sourcemap: true,
  external: [
    'electron',
    'electron-updater',
    'node-pty',
  ],
  alias: {
    '@shared': path.resolve(rootDir, 'src/shared'),
    '@main': path.resolve(rootDir, 'src/main'),
  },
};

/** The speech engine's own loader looks for npm packages; Nebulore ships the engine beside the app. */
export const speechEnginePlugin = {
  name: 'osmium-speech-engine',
  setup(build) {
    build.onResolve({ filter: /^\.\/addon\.js$/ }, (args) =>
      args.importer.includes('sherpa-onnx-node') ? { path: path.resolve(rootDir, 'src/main/speech/engineAddon.ts') } : undefined
    );
  },
};

export async function buildElectron() {
  await Promise.all([
    esbuild.build({
      ...sharedOptions,
      plugins: [speechEnginePlugin],
      entryPoints: [path.resolve(rootDir, 'src/main/speech/speechProcess.ts')],
      outfile: path.resolve(rootDir, 'dist-electron/speech-process.js'),
    }),
    esbuild.build({
      ...sharedOptions,
      entryPoints: [path.resolve(rootDir, 'src/main/bootstrap.ts')],
      outfile: path.resolve(rootDir, 'dist-electron/main.js'),
    }),
    esbuild.build({
      ...sharedOptions,
      entryPoints: [path.resolve(rootDir, 'src/main/main.ts')],
      outfile: path.resolve(rootDir, 'dist-electron/app-main.js'),
    }),
    esbuild.build({
      ...sharedOptions,
      entryPoints: [path.resolve(rootDir, 'src/main/preload.ts')],
      outfile: path.resolve(rootDir, 'dist-electron/preload.js'),
    }),
    // Standalone stdio bridge launched by MCP clients (no deps, no electron).
    esbuild.build({
      bundle: true,
      platform: 'node',
      target: 'node18',
      format: 'cjs',
      sourcemap: false,
      entryPoints: [path.resolve(rootDir, 'src/mcp-shim/osmium-mcp-shim.ts')],
      outfile: path.resolve(rootDir, 'dist-electron/osmium-mcp-shim.js'),
      banner: { js: '#!/usr/bin/env node' },
    }),
  ]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  buildElectron().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
