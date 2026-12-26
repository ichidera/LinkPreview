#!/usr/bin/env node
// stdio entry point for `linkpreview mcp` and the `linkpreview-mcp` bin.
// An MCP client spawns this process on demand; stdout is the protocol channel and logs go to stderr.

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { errorMessage } from '../core/errors.js';
import { createLinkPreviewMcpServer } from './server.js';

async function main(): Promise<void> {
  const server = createLinkPreviewMcpServer();
  // Attach before connecting so an immediate client close is never missed.
  process.stdin.on('end', () => {
    void server.close().finally(() => process.exit(0));
  });
  await server.connect(new StdioServerTransport());
}

main().catch((error: unknown) => {
  process.stderr.write(`LinkPreview MCP server failed to start: ${errorMessage(error)}\n`);
  process.exit(1);
});
