// Ephemeral static server for scanning a built folder. Binds 127.0.0.1 on an OS-assigned
// port and serves only files inside the chosen folder, with 404.html support for SEO probes.
import { existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer, type ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';

const HOST = '127.0.0.1';
const INDEX_FILE = 'index.html';
const NOT_FOUND_FILE = '404.html';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.pdf': 'application/pdf',
};

export interface ServedFolder {
  /** Loopback URL of the temporary server, for example http://127.0.0.1:54321/ */
  url: string;
  /** Stop accepting connections and resolve once the server is closed. */
  close(): Promise<void>;
}

function contentTypeFor(filePath: string): string {
  return MIME_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}

function isInside(root: string, candidate: string): boolean {
  return candidate === root || candidate.startsWith(root + sep);
}

function resolveRequestPath(root: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const candidate = resolve(root, `.${decoded.startsWith('/') ? decoded : `/${decoded}`}`);
  return isInside(root, candidate) ? candidate : null;
}

function isFile(filePath: string): boolean {
  try {
    return statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function writeResponse(
  res: ServerResponse,
  method: string,
  status: number,
  type: string,
  body: Buffer,
): void {
  res.writeHead(status, {
    'Content-Type': type,
    'Content-Length': body.byteLength,
    'Cache-Control': 'no-store',
  });
  res.end(method === 'HEAD' ? undefined : body);
}

async function sendNotFound(root: string, res: ServerResponse, method: string): Promise<void> {
  const notFoundPath = join(root, NOT_FOUND_FILE);
  try {
    const body = await readFile(notFoundPath);
    writeResponse(res, method, 404, contentTypeFor(notFoundPath), body);
  } catch {
    writeResponse(res, method, 404, 'text/plain; charset=utf-8', Buffer.from('404 Not Found\n', 'utf8'));
  }
}

/**
 * Serve a built folder on 127.0.0.1 for one scan.
 * The folder must contain index.html at its root; cleanup is the caller's responsibility via close().
 */
export async function serveFolder(folder: string): Promise<ServedFolder> {
  const root = resolve(folder);
  if (!isFile(join(root, INDEX_FILE))) {
    throw new Error(`Built folder "${root}" has no ${INDEX_FILE} at its root.`);
  }

  const server = createServer(async (req, res) => {
    const method = req.method ?? 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method not allowed');
      return;
    }

    let url: URL;
    try {
      url = new URL(req.url ?? '/', `http://${HOST}`);
    } catch {
      await sendNotFound(root, res, method);
      return;
    }
    const requested = resolveRequestPath(root, url.pathname);
    if (!requested) {
      await sendNotFound(root, res, method);
      return;
    }

    let filePath = requested;
    if (existsSync(requested)) {
      try {
        if (statSync(requested).isDirectory()) filePath = join(requested, INDEX_FILE);
      } catch {
        // Fall through to the read attempt, which returns the 404 page.
      }
    }

    try {
      const body = await readFile(filePath);
      writeResponse(res, method, 200, contentTypeFor(filePath), body);
    } catch {
      await sendNotFound(root, res, method);
    }
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, HOST, () => {
      server.removeListener('error', rejectListen);
      resolveListen();
    });
  });

  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('Could not determine the local folder server port.');
  }

  return {
    url: `http://${HOST}:${address.port}/`,
    close: () =>
      new Promise<void>((resolveClose) => {
        server.close(() => resolveClose());
        server.closeAllConnections?.();
      }),
  };
}
