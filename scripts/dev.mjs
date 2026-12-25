import { buildElectron } from './build-electron.mjs';
import { fetchSpeech } from './fetch-speech.mjs';
import { spawn } from 'node:child_process';
import { createServer } from 'vite';
import esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

async function start() {
  const server = await createServer({
    configFile: path.resolve(rootDir, 'vite.config.ts'),
  });
  await server.listen();
  const address = server.httpServer.address();
  const port = typeof address === 'object' && address ? address.port : 5173;
  const devUrl = `http://localhost:${port}`;

  const ctx = await esbuild.context({
    entryPoints: [
      path.resolve(rootDir, 'src/main/bootstrap.ts'),
      path.resolve(rootDir, 'src/main/main.ts'),
      path.resolve(rootDir, 'src/main/preload.ts'),
    ],
    outdir: path.resolve(rootDir, 'dist-electron'),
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
  });

  await fetchSpeech();
  // The speech process and the MCP bridge have their own bundles.
  await buildElectron();
  await ctx.rebuild();
  await ctx.watch();

  const child = spawn(String(electronPath), ['.'], {
    cwd: rootDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      VITE_DEV_SERVER_URL: devUrl,
    },
  });

  const cleanup = async () => {
    await ctx.dispose();
    await server.close();
    process.exit(0);
  };

  child.on('close', cleanup);
  process.on('SIGINT', () => {
    child.kill();
    cleanup();
  });
}

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
