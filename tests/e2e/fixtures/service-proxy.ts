import { createServer, request as upstreamRequest } from 'node:http';
import type { AddressInfo } from 'node:net';

// Keep a stable connection URL while observing or interrupting the real integration.
export async function serviceProxy(target: string, onRequest?: (path: string) => void) {
  const proxy = createServer((incoming, outgoing) => {
    onRequest?.(incoming.url ?? '/');
    const upstream = upstreamRequest(`${target}${incoming.url}`, { method: incoming.method, headers: incoming.headers }, (response) => {
      outgoing.writeHead(response.statusCode ?? 502, response.headers);
      response.pipe(outgoing);
    });
    upstream.on('error', () => {
      outgoing.writeHead(502);
      outgoing.end();
    });
    incoming.pipe(upstream);
  });
  await new Promise<void>((resolve) => proxy.listen(0, '0.0.0.0', resolve));
  const port = (proxy.address() as AddressInfo).port;
  return {
    baseUrl: `http://runner:${port}`,
    async close() {
      proxy.closeAllConnections();
      await new Promise<void>((resolve, reject) => proxy.close((error) => (error ? reject(error) : resolve())));
    },
  };
}
