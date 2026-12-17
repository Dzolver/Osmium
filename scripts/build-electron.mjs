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
    '@huggingface/transformers',
    'onnxruntime-node',
  ],
  alias: {
    '@shared': path.resolve(rootDir, 'src/shared'),
    '@main': path.resolve(rootDir, 'src/main'),
  },
};

export async function buildElectron() {
  await Promise.all([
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
  ]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  buildElectron().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
