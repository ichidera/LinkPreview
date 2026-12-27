#!/usr/bin/env node
// `linkpreview` command: starts the local web UI by default, runs the MCP stdio server with
// `mcp`, or scans one URL/built folder with `scan`.

import { VERSION } from '../shared/version.js';

const USAGE = `LinkPreview ${VERSION}

Usage:
  linkpreview [serve]      Start the local web UI on 127.0.0.1 (default port 4173).
  linkpreview scan <url-or-built-folder> [--json] [--export <file>] [--allow-third-party]
                           Scan one URL or built folder locally and print a report.
  linkpreview mcp          Run the MCP server over stdio for one MCP client session.
  linkpreview --help       Show this message.
  linkpreview --version    Print the version.

Environment:
  LINKPREVIEW_PORT         Port for the local UI server (default 4173, 0 picks a free port).
  LINKPREVIEW_TOR_SOCKS    Local SOCKS5 proxy for .onion targets (default probes 9050, then 9150).

MCP clients start \`linkpreview mcp\` (or the \`linkpreview-mcp\` bin) on demand over stdio; nothing stays running in the background.
Run \`linkpreview scan --help\` for scan options and exit codes.`;

const command = process.argv[2] ?? 'serve';

if (command === 'mcp') {
  await import('../mcp/index.js');
} else if (command === 'scan') {
  const { runScanCommand } = await import('./scan-command.js');
  process.exitCode = await runScanCommand(process.argv.slice(3));
} else if (command === 'serve') {
  await import('./index.js');
} else if (command === '--help' || command === '-h' || command === 'help') {
  console.log(USAGE);
} else if (command === '--version' || command === '-v') {
  console.log(VERSION);
} else {
  console.error(`Unknown command: ${command}\n`);
  console.error(USAGE);
  process.exitCode = 1;
}
