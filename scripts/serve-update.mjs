import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const patchDir = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(rootDir, 'release', 'patch-0.3.0');
const port = Number(process.env.PORT || 4123);

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${port}`);
    const relName = decodeURIComponent(path.basename(reqUrl.pathname));
    const filePath = path.join(patchDir, relName);
    if (!filePath.startsWith(patchDir) || !fsSync.existsSync(filePath)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const stat = await fs.stat(filePath);
    res.writeHead(200, {
      'Content-Length': stat.size,
      'Content-Type': relName.endsWith('.yml') ? 'text/yaml' : 'application/octet-stream',
    });
    fsSync.createReadStream(filePath).pipe(res);
  } catch {
    res.writeHead(500);
    res.end('Error');
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Nebulore local update feed serving ${patchDir} on http://127.0.0.1:${port}`);
});
