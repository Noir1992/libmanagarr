# LibManagarr

---

<p align="center">
  <a href="https://github.com/Noir1992/libmanagarr/releases"><img width="120" height="20" align="middle" alt="Release" src="https://img.shields.io/github/v/release/Noir1992/libmanagarr?label=release&color=blue"></a>
  <img src="docs/badge-divider.svg" alt="" align="middle">
  <img width="93" height="20" align="middle" alt="Angular" src="https://img.shields.io/badge/Angular-22-DD0031?logo=angular&logoColor=white">
  <img src="docs/badge-divider.svg" alt="" align="middle">
  <a href="https://sonarcloud.io/summary/new_code?id=Noir1992_libmanagarr"><img width="148" height="20" align="middle" alt="Quality Gate Status" src="https://sonarcloud.io/api/project_badges/measure?project=Noir1992_libmanagarr&metric=alert_status"></a>
  <img src="docs/badge-divider.svg" alt="" align="middle">
  <a href="https://sonarcloud.io/summary/new_code?id=Noir1992_libmanagarr"><img width="133" height="20" align="middle" alt="Maintainability Rating" src="https://sonarcloud.io/api/project_badges/measure?project=Noir1992_libmanagarr&metric=sqale_rating"></a><br>
  <a href="LICENSE"><img width="120" height="20" align="middle" alt="Apache License 2.0" src="https://img.shields.io/badge/license-Apache--2.0-blue"></a>
  <img src="docs/badge-divider.svg" alt="" align="middle">
  <img width="9" height="1" alt="" src="docs/badge-space.svg"><img width="75" height="20" align="middle" alt=".NET" src="https://img.shields.io/badge/.NET-10-512BD4?logo=dotnet&logoColor=white"><img width="9" height="1" alt="" src="docs/badge-space.svg">
  <img src="docs/badge-divider.svg" alt="" align="middle">
  <img width="8" height="1" alt="" src="docs/badge-space.svg"><a href="https://sonarcloud.io/summary/new_code?id=Noir1992_libmanagarr"><img width="132" height="20" align="middle" alt="Coverage" src="https://sonarcloud.io/api/project_badges/measure?project=Noir1992_libmanagarr&metric=coverage"></a><img width="8" height="1" alt="" src="docs/badge-space.svg">
  <img src="docs/badge-divider.svg" alt="" align="middle">
  <img width="16" height="1" alt="" src="docs/badge-space.svg"><a href="https://sonarcloud.io/summary/new_code?id=Noir1992_libmanagarr"><img width="101" height="20" align="middle" alt="Reliability Rating" src="https://sonarcloud.io/api/project_badges/measure?project=Noir1992_libmanagarr&metric=reliability_rating"></a><img width="16" height="1" alt="" src="docs/badge-space.svg"><br>
  <img width="9" height="1" alt="" src="docs/badge-space.svg"><img width="102" height="20" align="middle" alt="UI languages" src="https://img.shields.io/badge/i18n-en%20%C2%B7%20de%20%C2%B7%20fr-informational"><img width="9" height="1" alt="" src="docs/badge-space.svg">
  <img src="docs/badge-divider.svg" alt="" align="middle">
  <img width="93" height="20" align="middle" alt="" src="docs/badge-space.svg">
  <img src="docs/badge-divider.svg" alt="" align="middle">
  <img width="148" height="20" align="middle" alt="" src="docs/badge-space.svg">
  <img src="docs/badge-divider.svg" alt="" align="middle">
  <img width="19" height="1" alt="" src="docs/badge-space.svg"><a href="https://sonarcloud.io/summary/new_code?id=Noir1992_libmanagarr"><img width="95" height="20" align="middle" alt="Security Rating" src="https://sonarcloud.io/api/project_badges/measure?project=Noir1992_libmanagarr&metric=security_rating"></a><img width="19" height="1" alt="" src="docs/badge-space.svg">
</p>

LibManagarr is a companion web app for [Sonarr](https://sonarr.tv) and [Radarr](https://radarr.video).
It sits beside your existing *arr installation, reads their libraries through the public APIs and adds
the cross-instance features they don't offer themselves — all in one small container, no changes to
Sonarr or Radarr required.

Not affiliated with the Sonarr or Radarr projects.

>## AI disclosure
>
>This project uses AI to speedup development. Generated code is always checked by a human and is never trusted blindly!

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

