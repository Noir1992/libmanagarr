# <img src="frontend/public/icons/logo_libmanagarr.svg" alt="LibManagarr logo" width="20"> LibManagarr

LibManagarr is a self-hosted dashboard for your media library. Browse movies and series across
multiple Sonarr and Radarr instances, manage downloads and link movies to series specials.
Connect Seerr to manage requests and Jellyfin to explore watch history. LibManagarr runs in a single
Docker container alongside your existing services.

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

> [!NOTE]
> **AI disclosure**
>
> This project is developed with the help of AI to speed up development. A lot of human effort, thought and care goes into every feature. All features are manually tested before release.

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

**Notifications and tasks**

<p align="center">
  <img src="docs/screenshots/desktop/dark/notifications.png" width="48%" alt="Notifications and sync progress on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/notifications.png" width="48%" alt="Notifications and sync progress on desktop in light mode">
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

**Watch history by media type and user**

<p align="center">
  <img src="docs/screenshots/desktop/dark/watch-trend.png" width="48%" alt="Watch history by media type and user on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/watch-trend.png" width="48%" alt="Watch history by media type and user on desktop in light mode">
</p>

</details>

<details>
<summary>Settings and maintenance</summary>

**General settings**

<p align="center">
  <img src="docs/screenshots/desktop/dark/settings.png" width="48%" alt="General settings on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/settings.png" width="48%" alt="General settings on desktop in light mode">
</p>

**Sonarr, Radarr, Seerr and Jellyfin connections**

<p align="center">
  <img src="docs/screenshots/desktop/dark/settings-connections.png" width="48%" alt="Sonarr, Radarr, Seerr and Jellyfin connections on desktop in dark mode">
  <img src="docs/screenshots/desktop/light/settings-connections.png" width="48%" alt="Sonarr, Radarr, Seerr and Jellyfin connections on desktop in light mode">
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

**Notifications and tasks**

<p align="center">
  <img src="docs/screenshots/mobile/dark/notifications.png" width="36%" alt="Notifications and sync progress on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/notifications.png" width="36%" alt="Notifications and sync progress on mobile in light mode">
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

**Watch history by media type and user**

<p align="center">
  <img src="docs/screenshots/mobile/dark/watch-trend.png" width="36%" alt="Watch history by media type and user on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/watch-trend.png" width="36%" alt="Watch history by media type and user on mobile in light mode">
</p>

</details>

<details>
<summary>Settings and maintenance</summary>

**General settings**

<p align="center">
  <img src="docs/screenshots/mobile/dark/settings.png" width="36%" alt="General settings on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/settings.png" width="36%" alt="General settings on mobile in light mode">
</p>

**Sonarr, Radarr, Seerr and Jellyfin connections**

<p align="center">
  <img src="docs/screenshots/mobile/dark/settings-connections.png" width="36%" alt="Sonarr, Radarr, Seerr and Jellyfin connections on mobile in dark mode">
  <img src="docs/screenshots/mobile/light/settings-connections.png" width="36%" alt="Sonarr, Radarr, Seerr and Jellyfin connections on mobile in light mode">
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
- ***Download queue*** — track downloads, resolve import assignments and manage partial imports.
- ***Jellyfin watch history*** — explore viewing trends by media type and user across selected libraries.
- ***Live updates*** — receive changes through webhooks and keep open tabs up to date with server-sent events.
- ***Scheduled tasks*** — configure recurring syncs and run tasks on demand.
- ***Authentication*** — protect the admin account with optional two-factor authentication and recovery codes.
- ***Logs*** — review application activity and troubleshoot failed operations.
- ***[Managed media symlinks](docs/symlinks.md)*** — offer Radarr movies as specials of Sonarr series using relative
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
same UID/GID as Sonarr and Radarr if they share ownership of the media folders. Make sure the
mounted `/config` and `/app/data` directories are writable by the selected user. See the
[symlink guide](docs/symlinks.md) for media permissions and mount examples.

### Connect your services

Open **Settings → Connections** to add your instances. Follow the [integration guide](docs/integrations.md)
to set up synchronization and optional webhooks. If you use a reverse proxy, check the
[callback routes and headers](docs/reverse-proxy.md#webhooks) before enabling webhooks.

---

## Documentation

- [Integrations](docs/integrations.md) — connect Sonarr, Radarr, Seerr and Jellyfin.
- [Managed symlinks](docs/symlinks.md) — configure storage, create links and troubleshoot playback.
- [Reverse proxies](docs/reverse-proxy.md) — forward live updates and webhook calls.
- [Contributing](CONTRIBUTING.md) — develop, test and submit changes.

---

## License

LibManagarr is released under the [Apache License 2.0](LICENSE).

