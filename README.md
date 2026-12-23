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

The library in dark mode on desktop and mobile, using sample data. Select an image to see it at full size.

<p align="center">
  <img src="docs/screenshots/desktop/library.png" width="77%" alt="Library poster grid on desktop">
  <img src="docs/screenshots/mobile/library.png" width="20%" alt="Library poster grid on mobile">
</p>

<details>
<summary>Library and navigation</summary>

**Movies and series in table view**

<p align="center">
  <img src="docs/screenshots/desktop/library-table.png" width="77%" alt="Movies and series in table view on desktop">
  <img src="docs/screenshots/mobile/library-table.png" width="20%" alt="Movies and series in table view on mobile">
</p>

**Library filters**

<p align="center">
  <img src="docs/screenshots/desktop/filters.png" width="77%" alt="Library filters on desktop">
  <img src="docs/screenshots/mobile/filters.png" width="20%" alt="Library filters on mobile">
</p>

**Movie details**

<p align="center">
  <img src="docs/screenshots/desktop/movie.png" width="77%" alt="Movie details on desktop">
  <img src="docs/screenshots/mobile/movie.png" width="20%" alt="Movie details on mobile">
</p>

**Series and episodes**

<p align="center">
  <img src="docs/screenshots/desktop/series.png" width="77%" alt="Series and episodes on desktop">
  <img src="docs/screenshots/mobile/series.png" width="20%" alt="Series and episodes on mobile">
</p>

**Compact desktop sidebar and mobile menu**

<p align="center">
  <img src="docs/screenshots/desktop/navigation.png" width="77%" alt="Compact desktop sidebar and mobile menu on desktop">
  <img src="docs/screenshots/mobile/navigation.png" width="20%" alt="Compact desktop sidebar and mobile menu on mobile">
</p>

</details>

<details>
<summary>Requests, queue and symlinks</summary>

**Seerr requests**

<p align="center">
  <img src="docs/screenshots/desktop/requests.png" width="77%" alt="Seerr requests on desktop">
  <img src="docs/screenshots/mobile/requests.png" width="20%" alt="Seerr requests on mobile">
</p>

**Download queue**

<p align="center">
  <img src="docs/screenshots/desktop/queue.png" width="77%" alt="Download queue on desktop">
  <img src="docs/screenshots/mobile/queue.png" width="20%" alt="Download queue on mobile">
</p>

**Suggested links between movies and series specials**

<p align="center">
  <img src="docs/screenshots/desktop/symlinks.png" width="77%" alt="Suggested links between movies and series specials on desktop">
  <img src="docs/screenshots/mobile/symlinks.png" width="20%" alt="Suggested links between movies and series specials on mobile">
</p>

</details>

<details>
<summary>Calendar</summary>

**Weekly releases**

<p align="center">
  <img src="docs/screenshots/desktop/calendar.png" width="77%" alt="Weekly releases on desktop">
  <img src="docs/screenshots/mobile/calendar.png" width="20%" alt="Weekly releases on mobile">
</p>

**Monthly releases**

<p align="center">
  <img src="docs/screenshots/desktop/calendar-month.png" width="77%" alt="Monthly releases on desktop">
  <img src="docs/screenshots/mobile/calendar-month.png" width="20%" alt="Monthly releases on mobile">
</p>

**Release agenda**

<p align="center">
  <img src="docs/screenshots/desktop/calendar-agenda.png" width="77%" alt="Release agenda on desktop">
  <img src="docs/screenshots/mobile/calendar-agenda.png" width="20%" alt="Release agenda on mobile">
</p>

</details>

<details>
<summary>Statistics and history</summary>

**Media formats and codecs**

<p align="center">
  <img src="docs/screenshots/desktop/codec-statistics.png" width="77%" alt="Media formats and codecs on desktop">
  <img src="docs/screenshots/mobile/codec-statistics.png" width="20%" alt="Media formats and codecs on mobile">
</p>

**Library growth and change history**

<p align="center">
  <img src="docs/screenshots/desktop/library-trend.png" width="77%" alt="Library growth and change history on desktop">
  <img src="docs/screenshots/mobile/library-trend.png" width="20%" alt="Library growth and change history on mobile">
</p>

</details>

<details>
<summary>Settings and maintenance</summary>

**General settings**

<p align="center">
  <img src="docs/screenshots/desktop/settings.png" width="77%" alt="General settings on desktop">
  <img src="docs/screenshots/mobile/settings.png" width="20%" alt="General settings on mobile">
</p>

**Sonarr, Radarr and Seerr connections**

<p align="center">
  <img src="docs/screenshots/desktop/settings-connections.png" width="77%" alt="Sonarr, Radarr and Seerr connections on desktop">
  <img src="docs/screenshots/mobile/settings-connections.png" width="20%" alt="Sonarr, Radarr and Seerr connections on mobile">
</p>

**Symlink settings**

<p align="center">
  <img src="docs/screenshots/desktop/settings-symlinks.png" width="77%" alt="Symlink settings on desktop">
  <img src="docs/screenshots/mobile/settings-symlinks.png" width="20%" alt="Symlink settings on mobile">
</p>

**Scheduled tasks**

<p align="center">
  <img src="docs/screenshots/desktop/settings-tasks.png" width="77%" alt="Scheduled tasks on desktop">
  <img src="docs/screenshots/mobile/settings-tasks.png" width="20%" alt="Scheduled tasks on mobile">
</p>

**Backup and restore**

<p align="center">
  <img src="docs/screenshots/desktop/settings-backup.png" width="77%" alt="Backup and restore on desktop">
  <img src="docs/screenshots/mobile/settings-backup.png" width="20%" alt="Backup and restore on mobile">
</p>

**Application logs**

<p align="center">
  <img src="docs/screenshots/desktop/logs.png" width="77%" alt="Application logs on desktop">
  <img src="docs/screenshots/mobile/logs.png" width="20%" alt="Application logs on mobile">
</p>

**Release notes**

<p align="center">
  <img src="docs/screenshots/desktop/releases.png" width="77%" alt="Release notes on desktop">
  <img src="docs/screenshots/mobile/releases.png" width="20%" alt="Release notes on mobile">
</p>

</details>

<details>
<summary>Setup and account</summary>

**Admin setup**

<p align="center">
  <img src="docs/screenshots/desktop/setup.png" width="77%" alt="Admin setup on desktop">
  <img src="docs/screenshots/mobile/setup.png" width="20%" alt="Admin setup on mobile">
</p>

**Sign in**

<p align="center">
  <img src="docs/screenshots/desktop/login.png" width="77%" alt="Sign in on desktop">
  <img src="docs/screenshots/mobile/login.png" width="20%" alt="Sign in on mobile">
</p>

**Login protection**

<p align="center">
  <img src="docs/screenshots/desktop/settings-security.png" width="77%" alt="Login protection on desktop">
  <img src="docs/screenshots/mobile/settings-security.png" width="20%" alt="Login protection on mobile">
</p>

**Account and two-factor authentication**

<p align="center">
  <img src="docs/screenshots/desktop/settings-account.png" width="77%" alt="Account and two-factor authentication on desktop">
  <img src="docs/screenshots/mobile/settings-account.png" width="20%" alt="Account and two-factor authentication on mobile">
</p>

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

---

## Documentation

| Resource                                       | Description                                              |
| ---------------------------------------------- | -------------------------------------------------------- |
| [CONTRIBUTING.md](CONTRIBUTING.md)             | Local development, tests, lint, CI and repository layout |
| [docs/reverse-proxy.md](docs/reverse-proxy.md) | Live updates (Server-Sent Events) behind a reverse proxy |

---

## License

LibManagarr is released under the [Apache License 2.0](LICENSE).

