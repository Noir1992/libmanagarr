# Reverse proxies and live updates

Serve the LibManagarr UI at the root of a host such as `https://libmanagarr.example.org`.
Forward the UI and `/api/` to LibManagarr. The browser uses root-relative API paths.
A [webhook](#webhooks) can use a separate host or path prefix.

## HTTPS and trusted proxies

If your proxy terminates TLS, forward the original host, client IP and scheme. LibManagarr
processes `X-Forwarded-For` and `X-Forwarded-Proto` when you configure a trusted proxy.
Use the IP address of the proxy **as seen by LibManagarr**. In Docker this may be an
internal address.

For an HTTPS-only deployment, add these entries to the existing `environment` list of the
`libmanagarr` service in Docker Compose. Replace the example IP with your proxy's address.

```yaml
- ForwardedHeaders__KnownProxies__0=192.0.2.10
- Auth__RequireSecureCookies=true
```

Use `ForwardedHeaders__KnownProxies__1` for a second trusted proxy. Restrict direct access
to the upstream port. Enabling secure cookies requires HTTPS for browser access.

## NGINX example

Place these directives inside the HTTPS `server` block that receives requests directly from
clients. The example assumes NGINX can reach the Compose service at `libmanagarr:8080`.
Adjust both upstream addresses if you use a different host or port.

```nginx
proxy_http_version 1.1;
proxy_set_header Host $host;
proxy_set_header X-Forwarded-For $remote_addr;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header Connection "";

location / {
    proxy_pass http://libmanagarr:8080;
}

location ~ ^/api/(settings/symlinks|requests)/events$ {
    proxy_pass http://libmanagarr:8080;
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 60s;
}
```

Both locations inherit the shared headers. If you add a
[`proxy_set_header` directive](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_set_header)
inside a location, include the full set there. NGINX then stops inheriting the server-level set.

## Live updates

Each signed-in tab opens two Server-Sent Events (SSE) streams. No WebSocket upgrade is required.

| GET endpoint                    | Updates                                                                 |
| ------------------------------- | ----------------------------------------------------------------------- |
| `/api/settings/symlinks/events` | Symlinks, pending count, settings, library, download activity and queue |
| `/api/requests/events`          | Seerr request count and request list                                    |

Pass authentication cookies through and disable buffering and caching for both streams.
LibManagarr sends `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`.
Set the read timeout above the 20-second keepalive interval on every proxy in the path.
HTTP/2 on the browser side helps when many tabs are open.

After a reconnect the browser refreshes the current state. Events are never replayed.
The menu reads counts from `/api/settings/symlinks/count`, `/api/queue/count` and
`/api/requests/count`. These are ordinary HTTP requests.
If Seerr is configured without a confirmed webhook, LibManagarr refreshes the shared
request count every 60 seconds. A changing count alone does not confirm webhook delivery.

## Webhooks

In **Settings → Connections**, open an instance and enable **Webhooks**. Set **Webhook Base URL**
to the LibManagarr address that **the sending service can reach**. The field uses the saved
address or defaults to the browser's origin. In a container, `localhost` points back to that
container. Use an HTTP or HTTPS URL without credentials, query parameters or a fragment.

Use HTTPS for callbacks over untrusted networks. HTTP exposes authentication
headers, including Jellyfin's `X-LibManagarr-Token`, to anyone who can observe
the traffic. If TLS terminates at the proxy, keep the upstream connection on a
trusted, isolated network or use HTTPS there too.

LibManagarr appends the event path automatically. Forward each POST to LibManagarr with the
original JSON body, content type and authentication headers intact.

| Sender           | POST endpoint at LibManagarr                | Headers to preserve                                                   |
| ---------------- | ------------------------------------------- | --------------------------------------------------------------------- |
| Radarr or Sonarr | `/api/integrations/arr-events/{instanceId}` | `X-LibManagarr-Token` and, during tests, `X-LibManagarr-Verification` |
| Seerr            | `/api/seerr/events`                         | `Authorization`                                                       |
| Jellyfin         | `/api/playback/events/{id}`                 | `X-LibManagarr-Token`                                                 |

Jellyfin requires the [Webhook plugin](integrations.md#jellyfin). The callback ID
identifies the configured server. Preserve the generated URL and token header.

For example, with `https://hooks.example.org/libmanagarr` as the base URL, Seerr sends a POST
to `/libmanagarr/api/seerr/events`. Strip only the `/libmanagarr` prefix before forwarding it
to `/api/seerr/events` on LibManagarr.

If your proxy enforces an interactive login, exempt only the required callback POST routes
from that login. LibManagarr checks the webhook credentials itself. Keep the UI and other API
routes protected. Avoid redirects and make sure proxy authentication leaves Seerr's
`Authorization` header unchanged.

**Test** checks whether LibManagarr can reach the instance with its API key. For Sonarr, Radarr and Seerr,
**Create** and **Save** also test delivery in the opposite direction whenever webhooks are enabled. Saving
a changed webhook base URL updates the destination in the external system.
For Jellyfin, verify delivery with a playback event from a selected user.

## Troubleshooting

- **Updates arrive late or stop.** In the browser's Network panel, both streams should stay
  open with status `200` and content type `text/event-stream`. A pending request is normal.
  Check buffering and timeouts on both routes. The `SymlinkEvents` debug log records
  connections to the first stream only.
- **Test succeeds but webhook setup fails.** Check DNS, port and certificate trust from the
  sender's network. Look for the callback POST in the proxy access log. A login page or
  redirect usually means the wrong upstream or an authentication rule intercepted it.
  The test callback must reach the same LibManagarr process that started the test.
- **The proxy reports success but delivery is unconfirmed.** Verify the path and headers
  above. LibManagarr also returns `204` for ignored Radarr or Sonarr requests with invalid
  credentials. After correcting the configuration, use **Retry webhook** to verify delivery.
