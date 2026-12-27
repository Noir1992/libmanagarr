# LibManagarr

---

<table align="center">
  <tr>
    <td align="center" valign="top">
      <a href="https://github.com/Noir1992/libmanagarr/releases"><img alt="Release" src="https://img.shields.io/github/v/release/Noir1992/libmanagarr?label=release&color=blue"></a><br>
      <a href="LICENSE"><img alt="Apache License 2.0" src="https://img.shields.io/badge/license-Apache--2.0-blue"></a><br>
      <img alt="UI languages" src="https://img.shields.io/badge/i18n-en%20%C2%B7%20de%20%C2%B7%20fr-informational">
    </td>
    <td align="center" valign="top">
      <img alt="Angular" src="https://img.shields.io/badge/Angular-22-DD0031?logo=angular&logoColor=white"><br>
      <img alt=".NET" src="https://img.shields.io/badge/.NET-10-512BD4?logo=dotnet&logoColor=white">
    </td>
    <td align="center" valign="top">
      <a href="https://sonarcloud.io/summary/new_code?id=Noir1992_libmanagarr"><img alt="Quality Gate Status" src="https://sonarcloud.io/api/project_badges/measure?project=Noir1992_libmanagarr&metric=alert_status"></a><br>
      <a href="https://sonarcloud.io/summary/new_code?id=Noir1992_libmanagarr"><img alt="Coverage" src="https://sonarcloud.io/api/project_badges/measure?project=Noir1992_libmanagarr&metric=coverage"></a>
    </td>
    <td align="center" valign="top">
      <a href="https://sonarcloud.io/summary/new_code?id=Noir1992_libmanagarr"><img alt="Maintainability Rating" src="https://sonarcloud.io/api/project_badges/measure?project=Noir1992_libmanagarr&metric=sqale_rating"></a><br>
      <a href="https://sonarcloud.io/summary/new_code?id=Noir1992_libmanagarr"><img alt="Reliability Rating" src="https://sonarcloud.io/api/project_badges/measure?project=Noir1992_libmanagarr&metric=reliability_rating"></a><br>
      <a href="https://sonarcloud.io/summary/new_code?id=Noir1992_libmanagarr"><img alt="Security Rating" src="https://sonarcloud.io/api/project_badges/measure?project=Noir1992_libmanagarr&metric=security_rating"></a>
    </td>
  </tr>
</table>

LibManagarr is a companion web app for your existing *arr stack. It reads their libraries through the public APIs and adds
the cross-instance features they don't offer themselves — all in one small container, no changes to
Sonarr or Radarr required.

>## AI disclosure
>
>This project uses AI to speedup development. Generated code is always checked by a human and is never trusted blindly!

---

## Screenshots

![LibManagarr desktop library in dark mode with sample data](docs/screenshots/desktop/dark/library.png)

<details>
<summary><strong>Desktop</strong></summary>

Each pair shows dark mode on the left and light mode on the right.

<details>
<summary>Library and navigation</summary>

**Library poster grid**

<p align="center">
  <img src="docs/screenshots/desktop/dark/library.png" width="48%" alt="Library poster grid on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/library.png" width="48%" alt="Library poster grid on desktop in light mode">
</p>

**Movies and series in table view**

<p align="center">
  <img src="docs/screenshots/desktop/dark/library-table.png" width="48%" alt="Movies and series in table view on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/library-table.png" width="48%" alt="Movies and series in table view on desktop in light mode">
</p>

**Library filters**

<p align="center">
  <img src="docs/screenshots/desktop/dark/filters.png" width="48%" alt="Library filters on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/filters.png" width="48%" alt="Library filters on desktop in light mode">
</p>

**Movie details**

<p align="center">
  <img src="docs/screenshots/desktop/dark/movie.png" width="48%" alt="Movie details on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/movie.png" width="48%" alt="Movie details on desktop in light mode">
</p>

**Series and episodes**

<p align="center">
  <img src="docs/screenshots/desktop/dark/series.png" width="48%" alt="Series and episodes on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/series.png" width="48%" alt="Series and episodes on desktop in light mode">
</p>

**Compact sidebar**

<p align="center">
  <img src="docs/screenshots/desktop/dark/navigation.png" width="48%" alt="Compact sidebar on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/navigation.png" width="48%" alt="Compact sidebar on desktop in light mode">
</p>

</details>

<details>
<summary>Requests, queue and symlinks</summary>

**Seerr requests**

<p align="center">
  <img src="docs/screenshots/desktop/dark/requests.png" width="48%" alt="Seerr requests on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/requests.png" width="48%" alt="Seerr requests on desktop in light mode">
</p>

**Download queue**

<p align="center">
  <img src="docs/screenshots/desktop/dark/queue.png" width="48%" alt="Download queue on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/queue.png" width="48%" alt="Download queue on desktop in light mode">
</p>

**Suggested links between movies and series specials**

<p align="center">
  <img src="docs/screenshots/desktop/dark/symlinks.png" width="48%" alt="Suggested links between movies and series specials on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/symlinks.png" width="48%" alt="Suggested links between movies and series specials on desktop in light mode">
</p>

</details>

<details>
<summary>Calendar</summary>

**Weekly releases**

<p align="center">
  <img src="docs/screenshots/desktop/dark/calendar.png" width="48%" alt="Weekly releases on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/calendar.png" width="48%" alt="Weekly releases on desktop in light mode">
</p>

**Monthly releases**

<p align="center">
  <img src="docs/screenshots/desktop/dark/calendar-month.png" width="48%" alt="Monthly releases on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/calendar-month.png" width="48%" alt="Monthly releases on desktop in light mode">
</p>

**Release agenda**

<p align="center">
  <img src="docs/screenshots/desktop/dark/calendar-agenda.png" width="48%" alt="Release agenda on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/calendar-agenda.png" width="48%" alt="Release agenda on desktop in light mode">
</p>

</details>

<details>
<summary>Statistics and history</summary>

**Media formats and codecs**

<p align="center">
  <img src="docs/screenshots/desktop/dark/codec-statistics.png" width="48%" alt="Media formats and codecs on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/codec-statistics.png" width="48%" alt="Media formats and codecs on desktop in light mode">
</p>

**Library growth and change history**

<p align="center">
  <img src="docs/screenshots/desktop/dark/library-trend.png" width="48%" alt="Library growth and change history on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/library-trend.png" width="48%" alt="Library growth and change history on desktop in light mode">
</p>

</details>

<details>
<summary>Settings and maintenance</summary>

**General settings**

<p align="center">
  <img src="docs/screenshots/desktop/dark/settings.png" width="48%" alt="General settings on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/settings.png" width="48%" alt="General settings on desktop in light mode">
</p>

**Sonarr, Radarr and Seerr connections**

<p align="center">
  <img src="docs/screenshots/desktop/dark/settings-connections.png" width="48%" alt="Sonarr, Radarr and Seerr connections on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/settings-connections.png" width="48%" alt="Sonarr, Radarr and Seerr connections on desktop in light mode">
</p>

**Symlink settings**

<p align="center">
  <img src="docs/screenshots/desktop/dark/settings-symlinks.png" width="48%" alt="Symlink settings on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/settings-symlinks.png" width="48%" alt="Symlink settings on desktop in light mode">
</p>

**Scheduled tasks**

<p align="center">
  <img src="docs/screenshots/desktop/dark/settings-tasks.png" width="48%" alt="Scheduled tasks on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/settings-tasks.png" width="48%" alt="Scheduled tasks on desktop in light mode">
</p>

**Backup and restore**

<p align="center">
  <img src="docs/screenshots/desktop/dark/settings-backup.png" width="48%" alt="Backup and restore on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/settings-backup.png" width="48%" alt="Backup and restore on desktop in light mode">
</p>

**Application logs**

<p align="center">
  <img src="docs/screenshots/desktop/dark/logs.png" width="48%" alt="Application logs on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/logs.png" width="48%" alt="Application logs on desktop in light mode">
</p>

**Release notes**

<p align="center">
  <img src="docs/screenshots/desktop/dark/releases.png" width="48%" alt="Release notes on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/releases.png" width="48%" alt="Release notes on desktop in light mode">
</p>

</details>

</details>

<details>
<summary><strong>Mobile</strong></summary>

Each pair shows dark mode on the left and light mode on the right.

<details>
<summary>Library and navigation</summary>

**Library poster grid**

<p align="center">
  <img src="docs/screenshots/mobile/dark/library.png" width="36%" alt="Library poster grid on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/library.png" width="36%" alt="Library poster grid on mobile in light mode">
</p>

**Movies and series in table view**

<p align="center">
  <img src="docs/screenshots/mobile/dark/library-table.png" width="36%" alt="Movies and series in table view on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/library-table.png" width="36%" alt="Movies and series in table view on mobile in light mode">
</p>

**Library filters**

<p align="center">
  <img src="docs/screenshots/mobile/dark/filters.png" width="36%" alt="Library filters on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/filters.png" width="36%" alt="Library filters on mobile in light mode">
</p>

**Movie details**

<p align="center">
  <img src="docs/screenshots/mobile/dark/movie.png" width="36%" alt="Movie details on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/movie.png" width="36%" alt="Movie details on mobile in light mode">
</p>

**Series and episodes**

<p align="center">
  <img src="docs/screenshots/mobile/dark/series.png" width="36%" alt="Series and episodes on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/series.png" width="36%" alt="Series and episodes on mobile in light mode">
</p>

**Navigation menu**

<p align="center">
  <img src="docs/screenshots/mobile/dark/navigation.png" width="36%" alt="Navigation menu on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/navigation.png" width="36%" alt="Navigation menu on mobile in light mode">
</p>

</details>

<details>
<summary>Requests, queue and symlinks</summary>

**Seerr requests**

<p align="center">
  <img src="docs/screenshots/mobile/dark/requests.png" width="36%" alt="Seerr requests on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/requests.png" width="36%" alt="Seerr requests on mobile in light mode">
</p>

**Download queue**

<p align="center">
  <img src="docs/screenshots/mobile/dark/queue.png" width="36%" alt="Download queue on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/queue.png" width="36%" alt="Download queue on mobile in light mode">
</p>

**Suggested links between movies and series specials**

<p align="center">
  <img src="docs/screenshots/mobile/dark/symlinks.png" width="36%" alt="Suggested links between movies and series specials on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/symlinks.png" width="36%" alt="Suggested links between movies and series specials on mobile in light mode">
</p>

</details>

<details>
<summary>Calendar</summary>

**Weekly releases**

<p align="center">
  <img src="docs/screenshots/mobile/dark/calendar.png" width="36%" alt="Weekly releases on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/calendar.png" width="36%" alt="Weekly releases on mobile in light mode">
</p>

**Monthly releases**

<p align="center">
  <img src="docs/screenshots/mobile/dark/calendar-month.png" width="36%" alt="Monthly releases on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/calendar-month.png" width="36%" alt="Monthly releases on mobile in light mode">
</p>

**Release agenda**

<p align="center">
  <img src="docs/screenshots/mobile/dark/calendar-agenda.png" width="36%" alt="Release agenda on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/calendar-agenda.png" width="36%" alt="Release agenda on mobile in light mode">
</p>

</details>

<details>
<summary>Statistics and history</summary>

**Media formats and codecs**

<p align="center">
  <img src="docs/screenshots/mobile/dark/codec-statistics.png" width="36%" alt="Media formats and codecs on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/codec-statistics.png" width="36%" alt="Media formats and codecs on mobile in light mode">
</p>

**Library growth and change history**

<p align="center">
  <img src="docs/screenshots/mobile/dark/library-trend.png" width="36%" alt="Library growth and change history on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/library-trend.png" width="36%" alt="Library growth and change history on mobile in light mode">
</p>

</details>

<details>
<summary>Settings and maintenance</summary>

**General settings**

<p align="center">
  <img src="docs/screenshots/mobile/dark/settings.png" width="36%" alt="General settings on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/settings.png" width="36%" alt="General settings on mobile in light mode">
</p>

**Sonarr, Radarr and Seerr connections**

<p align="center">
  <img src="docs/screenshots/mobile/dark/settings-connections.png" width="36%" alt="Sonarr, Radarr and Seerr connections on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/settings-connections.png" width="36%" alt="Sonarr, Radarr and Seerr connections on mobile in light mode">
</p>

**Symlink settings**

<p align="center">
  <img src="docs/screenshots/mobile/dark/settings-symlinks.png" width="36%" alt="Symlink settings on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/settings-symlinks.png" width="36%" alt="Symlink settings on mobile in light mode">
</p>

**Scheduled tasks**

<p align="center">
  <img src="docs/screenshots/mobile/dark/settings-tasks.png" width="36%" alt="Scheduled tasks on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/settings-tasks.png" width="36%" alt="Scheduled tasks on mobile in light mode">
</p>

**Backup and restore**

<p align="center">
  <img src="docs/screenshots/mobile/dark/settings-backup.png" width="36%" alt="Backup and restore on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/settings-backup.png" width="36%" alt="Backup and restore on mobile in light mode">
</p>

**Application logs**

<p align="center">
  <img src="docs/screenshots/mobile/dark/logs.png" width="36%" alt="Application logs on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/logs.png" width="36%" alt="Application logs on mobile in light mode">
</p>

**Release notes**

<p align="center">
  <img src="docs/screenshots/mobile/dark/releases.png" width="36%" alt="Release notes on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/releases.png" width="36%" alt="Release notes on mobile in light mode">
</p>

</details>

</details>

[How to regenerate the screenshots](CONTRIBUTING.md#readme-screenshots)

---

## Features

- ***Unified library*** — one view across all configured Sonarr and Radarr instances, with filters,
  change history and a snapshot archive.
  For Sonarr, **Running** means the latest regular season has started and more episodes are
  expected. **Continuing** covers returning series with no season currently airing.
- ***Statistics*** — library trend charts and per-file codec statistics for movies and episodes.
- ***Calendar*** — upcoming episode and movie releases (week / month / agenda views) with release-type
  filters and missing/partial status against your libraries.
- ***Requests*** — view, approve, decline and edit requests through a Seerr integration.
- ***Managed media symlinks*** — offer Radarr movies as specials of Sonarr series using relative
  symbolic links. Automatic matching, health checks, upgrades when Radarr replaces a file, and
  crash-safe create/edit/delete with full audit trail.
- ***Backup & restore*** — encrypted (AES-256-GCM) export/import of settings and database as a single
  `.lmbak` archive, with preview, rollback journal and automatic host restart.
- ***Multiple UI languages*** — English, German and French. Library and symlink titles follow the
  selected language when translations are available, with cached fallback titles and background
  loading. Radarr movie titles are supported; Sonarr titles depend on explicitly supplied translations
  (the stable episode API provides none). Matching decisions and media paths stay independent of the
  display language.

---

## Installation

LibManagarr ships as a single Docker image: the ASP.NET backend serves the API under `/api` and the
Angular frontend from the same port.

```yaml
services:
  libmanagarr:
    image: ghcr.io/noir1992/libmanagarr:latest
    user: "568:568"                    # optional - match the UID/GID of Sonarr/Radarr
    ports:
      - "8080:8080"
    environment:
      - HTTP_PORTS=8080
    volumes:
      - ./libmanagarr-config:/config   # settings.json, database, logs
      - ./media:/media                 # Media library root folder (optional) - required for symlink functionality
      - ./libmanagarr-data:/app/data   # poster cache (optional)
    restart: unless-stopped
```

The UI is then available at `http://localhost:8080`. During the first start an admin account has to be created.

The container runs as the non-root user `app` (UID 1654) by default. Use the `user:` option to change this. Pick the
same UID/GID as your Sonarr/Radarr containers (required for the symlink feature to write into your media library) and
make sure the mounted `/config` and `/app/data` directories are writable for that user, e.g. 
`chown -R 568:568 ./libmanagarr-config ./libmanagarr-data`.

### Webhook callback address

By default, LibManagarr reuses the saved callback address or uses the address you opened in your browser.
If Radarr, Sonarr or Seerr runs in another container, `localhost` points to that container. Set
`Webhooks__CallbackBaseUrl=http://libmanagarr:8080` on LibManagarr when the services share a Docker
network, or use another HTTP(S) base URL reachable from each service. Omit the event path.
This setting takes precedence when a webhook is configured. For an active webhook, disable it and save,
then enable it and save again. If the webhook is marked **Incomplete**, its switch is already off.
Enable it and save to retry setup with the new address. Radarr and Sonarr verify delivery with a test
event. Seerr confirms its saved settings only.

---

## Removing managed symlinks

LibManagarr checks the episode, file ID and mapped path before asking Sonarr to delete an
episode file. Sonarr may remove the link from disk itself. LibManagarr only removes a remaining
link after Sonarr confirms deletion or reports that the episode has no file. A failed request
is never replayed automatically. If the response was lost, check Sonarr before trying again.

Changing the Sonarr address or API key starts a new connection. Sync the library again.
Before switching to another database at the same address with the same credentials, remove
the old instance and configure a new one so old snapshots cannot be reused.

For unfinished deletions from older releases, check the original Sonarr server and the link
path. On the current release, enable **Symlinks** if necessary and confirm manual cleanup.
Before downgrading, resolve these entries and let library refreshes finish on the current
release. Back up the configuration and database together. Older releases may replay unfinished deletions against a different server or discard
pending refreshes.

## Documentation

| Resource                                       | Description                                              |
| ---------------------------------------------- | -------------------------------------------------------- |
| [CONTRIBUTING.md](CONTRIBUTING.md)             | Local development, tests, lint, CI and repository layout |
| [docs/reverse-proxy.md](docs/reverse-proxy.md) | Live updates (Server-Sent Events) behind a reverse proxy |

---

## License

LibManagarr is released under the [Apache License 2.0](LICENSE).

