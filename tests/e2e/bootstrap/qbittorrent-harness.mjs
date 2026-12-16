// Test-only qBittorrent Web API transport. ARR itself performs tracking, import and notifications.
// Jobs contain only copied synthetic baseline media; no torrent peers or external network are used.
import { createServer } from 'node:http';
import { once } from 'node:events';

export async function downloadClientHarness(port = 8098, host = '0.0.0.0') {
  const jobs = new Map();
  const requests = [];
  const sockets = new Set();
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://runner');
    const [, service] = url.pathname.split('/');
    const path = url.pathname.replace(/^\/(sonarr|radarr)/, '');
    requests.push({ service, method: request.method, path });
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const rawForm = Buffer.concat(chunks).toString('utf8');
    const form = new URLSearchParams(rawForm);
    if (path === '/api/v2/torrents/add') {
      const hash = (form.get('urls') ?? rawForm).match(/btih(?::|%3A)([a-f0-9]{40})/i)?.[1]?.toLowerCase();
      if (jobs.has(hash)) jobs.get(hash).added = true;
      requests.at(-1).matchedJob = jobs.has(hash);
    }
    const json = (value) => response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
    if (path === '/api/v2/app/webapiVersion') return response.end('2.8.3');
    if (path === '/api/v2/app/version') return response.end('v4.6.7');
    if (path === '/api/v2/app/preferences') return json({ save_path: '/media/probe/tracked/', dht: true, queueing_enabled: false });
    if (path === '/api/v2/torrents/categories') return json({ e2e: { name: 'e2e', savePath: '/media/probe/tracked/' } });
    if (path === '/api/v2/torrents/info')
      return json(
        [...jobs.values()]
          .filter((job) => job.service === service && job.added)
          .map((job) => ({
            hash: job.hash,
            name: job.name,
            category: 'e2e',
            state: job.completed ? 'pausedUP' : 'downloading',
            size: job.size,
            total_size: job.size,
            amount_left: job.completed ? 0 : job.size,
            progress: job.completed ? 1 : 0,
            downloaded: job.completed ? job.size : 0,
            uploaded: 0,
            save_path: '/media/probe/tracked/',
            content_path: job.path,
            ratio: 0,
            ratio_limit: -1,
            seeding_time: 0,
            seeding_time_limit: -1,
            eta: 0,
            added_on: Math.floor(Date.now() / 1000),
            completion_on: job.completed ? Math.floor(Date.now() / 1000) : -1,
          })),
      );
    if (path === '/api/v2/torrents/properties')
      return json({
        save_path: '/media/probe/tracked/',
        total_size: 2000000,
        creation_date: 0,
        addition_date: 0,
        completion_date: 0,
        seeding_time: 0,
        share_ratio: 0,
      });
    if (path === '/api/v2/torrents/files') return json([]);
    if (request.method === 'POST') return response.end('Ok.');
    response.writeHead(404, { 'Content-Type': 'text/plain' }).end('Unexpected harness request');
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  server.listen(port, host);
  await once(server, 'listening');
  return {
    port: server.address().port,
    jobs,
    requests,
    close() {
      server.close();
      for (const socket of sockets) socket.destroy();
    },
  };
}
