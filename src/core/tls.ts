import net from 'node:net';
import tls from 'node:tls';

export interface TlsProbeResult {
  trusted: boolean;
  error: string | null;
}

/**
 * Check a local HTTPS endpoint's certificate against Node's trust store.
 * Used only to decide whether to show the self-signed certificate warning:
 * the scan already tells Chromium to accept local certificates.
 */
export function probeTlsCertificate(hostname: string, port: number, timeoutMs = 3000): Promise<TlsProbeResult> {
  return new Promise((resolve) => {
    const host = hostname.replace(/^\[|\]$/g, '');
    let settled = false;
    let socket: tls.TLSSocket;
    const finish = (result: TlsProbeResult): void => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };
    try {
      socket = tls.connect({
        host,
        port,
        servername: net.isIP(host) ? undefined : host,
        rejectUnauthorized: true,
        timeout: timeoutMs,
      });
    } catch (error) {
      resolve({ trusted: false, error: error instanceof Error ? error.message : String(error) });
      return;
    }
    socket.once('secureConnect', () => {
      finish({ trusted: socket.authorized, error: socket.authorized ? null : String(socket.authorizationError ?? 'certificate not trusted') });
    });
    socket.once('timeout', () => finish({ trusted: false, error: 'TLS check timed out' }));
    socket.once('error', (error: NodeJS.ErrnoException) => finish({ trusted: false, error: error.code ?? error.message }));
  });
}
