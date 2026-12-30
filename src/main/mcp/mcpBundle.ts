/**
 * Builds an MCP Bundle (.mcpb) for one-click install in Claude Desktop.
 * The bundle only contains the dependency-free stdio shim; it carries NO secrets — the shim reads
 * the per-user token from ~/.osmium/mcp-endpoint.json at runtime.
 */
import fs from 'node:fs/promises';
import AdmZip from 'adm-zip';

export interface McpbOptions {
  shimSourcePath: string;
  iconPath?: string;
  /** Licenses of what the plugin is made of. */
  noticesPath?: string;
  version: string;
  outPath: string;
}

export function buildMcpbManifest(version: string, hasIcon: boolean): Record<string, unknown> {
  return {
    manifest_version: '0.3',
    name: 'osmium',
    display_name: 'Nebulore',
    version,
    description: 'Read, write and organise your local Nebulore world-building vault from Claude.',
    long_description:
      'Connects Claude to the Nebulore desktop app running on this computer. Claude can search and read notes, ' +
      'follow [[links]] and the relationship graph, create and edit notes, tables, properties, canvases and kanban ' +
      'boards, and open things in the Nebulore window. Everything runs locally; Nebulore decides what Claude may do ' +
      '(Settings → Plugins) and can require your approval for every change.',
    author: { name: 'Dzolver', url: 'https://github.com/Dzolver/Osmium' },
    repository: { type: 'git', url: 'https://github.com/Dzolver/Osmium' },
    homepage: 'https://github.com/Dzolver/Osmium',
    documentation: 'https://github.com/Dzolver/Osmium/blob/main/docs/MCP.md',
    support: 'https://github.com/Dzolver/Osmium/issues',
    ...(hasIcon ? { icon: 'icon.png' } : {}),
    server: {
      type: 'node',
      entry_point: 'server/osmium-mcp-shim.js',
      mcp_config: {
        command: 'node',
        args: ['${__dirname}/server/osmium-mcp-shim.js'],
        env: {},
      },
    },
    tools_generated: true,
    keywords: ['osmium', 'notes', 'markdown', 'worldbuilding', 'knowledge-graph'],
    license: 'AGPL-3.0-only',
    compatibility: { platforms: ['win32', 'darwin', 'linux'], runtimes: { node: '>=18.0.0' } },
  };
}

export async function buildMcpb(opts: McpbOptions): Promise<string> {
  const zip = new AdmZip();
  let hasIcon = false;
  if (opts.iconPath) {
    try {
      zip.addFile('icon.png', await fs.readFile(opts.iconPath));
      hasIcon = true;
    } catch {
      // icon optional
    }
  }
  zip.addFile('server/osmium-mcp-shim.js', await fs.readFile(opts.shimSourcePath));
  if (opts.noticesPath) zip.addFile('THIRD-PARTY-NOTICES.txt', await fs.readFile(opts.noticesPath));
  zip.addFile(
    'manifest.json',
    Buffer.from(JSON.stringify(buildMcpbManifest(opts.version, hasIcon), null, 2), 'utf-8')
  );
  await fs.writeFile(opts.outPath, zip.toBuffer());
  return opts.outPath;
}
