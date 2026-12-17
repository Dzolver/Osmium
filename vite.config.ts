import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// The production CSP in index.html forbids inline scripts (XSS hardening). Vite's dev server
// injects an inline React Fast Refresh preamble and needs a websocket for HMR, so relax the
// policy ONLY when serving in development; `vite build` output keeps the strict policy.
const devCspRelax: Plugin = {
  name: 'osmium-dev-csp-relax',
  apply: 'serve',
  transformIndexHtml(html) {
    return html
      .replace("script-src 'self';", "script-src 'self' 'unsafe-inline';")
      .replace("connect-src 'self' osmium-vault:;", "connect-src 'self' osmium-vault: ws://localhost:5173 http://localhost:5173;");
  },
};

export default defineConfig({
  plugins: [react(), devCspRelax],
  base: './',
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, 'src/shared'),
      '@renderer': path.resolve(__dirname, 'src/renderer'),
      '@main': path.resolve(__dirname, 'src/main'),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
