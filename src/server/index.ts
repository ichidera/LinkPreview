import { detectTor } from '../core/tor.js';
import { createLinkPreviewServer } from './app.js';

const app = createLinkPreviewServer();

function shutdown(code: number): void {
  void app.close().finally(() => process.exit(code));
}

try {
  const info = await app.listen();
  const tor = await detectTor();
  console.log(`LinkPreview is running locally at ${info.url}`);
  console.log('Bound to 127.0.0.1 only. No external APIs, CDNs, remote fonts or telemetry.');
  console.log(tor.message);
  console.log('Press Ctrl+C to stop.');
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
