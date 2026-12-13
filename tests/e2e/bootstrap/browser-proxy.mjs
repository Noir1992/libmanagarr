// Only this sidecar has a host-facing bridge. The application and ARR stay on the internal network.
import { createServer, request } from 'node:http';

for (const [port, host, targetPort] of [
  [8090, 'app', 8080],
  [8091, 'sonarr', 8989],
  [8092, 'radarr', 7878],
]) {
  createServer((incoming, outgoing) => {
    const upstream = request(
      {
        host,
        port: targetPort,
        path: incoming.url,
        method: incoming.method,
        headers: { ...incoming.headers, host: incoming.headers.host },
      },
      (response) => {
        outgoing.writeHead(response.statusCode, response.headers);
        response.pipe(outgoing);
      },
    );
    upstream.on('error', () => {
      if (!outgoing.headersSent) outgoing.writeHead(502);
      outgoing.end();
    });
    outgoing.on('close', () => upstream.destroy());
    incoming.pipe(upstream);
  }).listen(port, '0.0.0.0');
}
