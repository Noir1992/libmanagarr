# Live updates and reverse proxies

LibManagarr pushes changes to open browser tabs through Server-Sent Events (SSE). Every
authenticated browser session keeps two long-lived connections open:

| Endpoint                        | Updates                                                                                            |
| ------------------------------- | -------------------------------------------------------------------------------------------------- |
| `/api/settings/symlinks/events` | Symlinks (links, suggestions, rejections, pending count, settings), library and download activity |
| `/api/requests/events`          | Seerr request count and request list                                                               |

Despite its name, the first stream also carries library and download activity, for example the
"Downloading" state on media cards after a Sonarr or Radarr webhook. Both streams behave the same
way, so a reverse proxy has to treat both routes identically.

## Proxy requirements

- Allow streaming responses: disable response buffering and caching on both routes.
- Keep the proxy's idle/read timeout above the 20-second keepalive interval.
- Preserve your deployment's existing forwarded headers and authentication cookies.

Both endpoints send `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`. For nginx,
for example:

```nginx
location ~ ^/api/(settings/symlinks|requests)/events$ {
    proxy_pass http://libmanagarr:8080;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 60s;
}
```

If only one of the two routes is configured for streaming, the other one may deliver updates late
or keep reconnecting.

## Behaviour notes

- HTTP/2 on the browser-facing connection is recommended when many tabs are open, because each tab
  holds two streams and HTTP/1.1 browsers allow only a few connections per host.
- Reconnects always reconcile the current state; events are not archived or replayed.
- Only the symlink stream is logged: debug logs under `SymlinkEvents` record its connections, and
  browser debug logs record its reconnects and refreshed areas, without logging keepalives. The
  request stream does not log connections.

## Menu counters and file checks

- The symlink counter in the menu reads `/api/settings/symlinks/count`, which counts stored pending
  rows without contacting Arr or probing files.
- The request counter reads `/api/requests/count`. One cached Seerr read is shared by all browser
  sessions and refreshed when Seerr reports a change.
- Existing-file checks used for display are cached in memory, refreshed asynchronously after relevant
  writes and every five minutes to detect external filesystem changes. Preview and confirmation still
  validate the current filesystem and source versions immediately before acting.
