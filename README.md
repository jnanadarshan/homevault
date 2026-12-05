<div align="center">

# 🏠 HomeVault

**A self-hosted home inventory that tells you what you own and exactly where it is.**

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](LICENSE)
[![Image](https://img.shields.io/badge/ghcr.io-jnanadarshan%2Fhomevault-2496ED?logo=docker&logoColor=white)](https://github.com/jnanadarshan/homevault/pkgs/container/homevault)
![Platforms](https://img.shields.io/badge/platforms-amd64%20%7C%20arm64-555)

**[Documentation](https://jnanadarshan.github.io/homevault/)** ·
[Quick start](https://jnanadarshan.github.io/homevault/getting-started/quick-start/) ·
[User guide](https://jnanadarshan.github.io/homevault/guide/concepts/) ·
[API](https://jnanadarshan.github.io/homevault/api-overview/) ·
[Wiki](https://github.com/jnanadarshan/homevault/wiki)

![HomeVault dashboard](docs/assets/screenshots/dashboard.png)

</div>

## Overview

HomeVault models your home the way it actually is: **floors → rooms → shelves →
boxes → items**. Every item knows its full location, so you can find the
Christmas lights without opening every box in the garage.

- 📦 Items with photos, quantities, prices, expiry and warranty dates
- 🔍 Full-text search, plus camera scanning of barcodes and QR box labels
- 🗺️ Floor plans, segments, categories, tags, and low-stock, expiry and warranty alerts
- 📋 Room-by-room audits with a list of missing things, and quick add for filling boxes
- 🧾 Warranties, receipts and manuals attached to items
- 👥 Optional login with admin, editor and viewer roles, change history and recovery
- 💾 Scheduled backups with NAS and S3 copies, and CSV import/export
- 📱 Installable on your phone, with offline viewing
- 🔌 REST API with read-only or read-write keys
- 🔒 One container and one volume, with no cloud or telemetry. Runs on a Raspberry Pi
- 🔔 Tells you when a new release is out, using a daily GitHub check you can turn off

## Quick start

Save this as `docker-compose.yml`:

```yaml
services:
  homevault:
    image: ghcr.io/jnanadarshan/homevault:latest
    container_name: homevault
    restart: unless-stopped
    ports:
      - "5959:5959"
    volumes:
      # Left side: any folder on the host (database, images, backups), e.g.
      #   /home/youruser/appdata/homevault:/homevault
      - ./data:/homevault
      - /etc/localtime:/etc/localtime:ro  # time zone for backup schedules
    # PUID/PGID: owner of the files in the data folder (run `id` for yours).
    environment:
      - PUID=1000
      - PGID=1000
      - LOG_LEVEL=warn

    # Hardening. Never use "privileged: true".
    cap_drop: [ALL]
    cap_add:  # start-up supervisor only
      - CHOWN
      - DAC_OVERRIDE
      - SETUID
      - SETGID
      - KILL
    security_opt: ["no-new-privileges:true"]
    read_only: true
    tmpfs: [/tmp, /run, /data/backups]
    pids_limit: 256

    # Limits sized for a Raspberry Pi
    mem_limit: 1g
    cpus: 2
    logging:
      driver: json-file
      options: { max-size: "10m", max-file: "3" }
```

In the data volume, change only the left side: it can be any folder dedicated to
HomeVault, such as `/home/youruser/appdata/homevault`. Keep `/homevault` on the
right. If your user or group id isn't 1000 (run `id`), change `PUID` and `PGID`;
the contents of the folder are handed to them at start.

Then start it:

```bash
docker compose up -d
```

Open **http://localhost:5959**. To try it with sample data, go to **Settings →
General → Test Data → Populate Test Data**.

> ⚠️ Login is **off until you turn it on** under Settings → Security. Until then,
> keep HomeVault on a trusted network. See the
> [security model](https://jnanadarshan.github.io/homevault/security/).

## Documentation

| Topic | |
|---|---|
| Install, HTTPS, updating | [Get started](https://jnanadarshan.github.io/homevault/getting-started/installation/) |
| Environment variables and data layout | [Configuration](https://jnanadarshan.github.io/homevault/configuration/) |
| Using the app | [User guide](https://jnanadarshan.github.io/homevault/guide/concepts/) |
| Protecting your data | [Backups & restore](https://jnanadarshan.github.io/homevault/backups/) |
| Scripting and integrations | [REST API](https://jnanadarshan.github.io/homevault/api-overview/) |
| Something not working | [Troubleshooting](https://jnanadarshan.github.io/homevault/troubleshooting/) |

The documentation sources live in [docs/](docs/).

## Wiki

The same guides are on the [GitHub wiki](https://github.com/jnanadarshan/homevault/wiki):

| Section | Pages |
|---|---|
| Get started | [Quick start](https://github.com/jnanadarshan/homevault/wiki/Quick-start) · [Installation](https://github.com/jnanadarshan/homevault/wiki/Installation) · [HTTPS](https://github.com/jnanadarshan/homevault/wiki/HTTPS-and-reverse-proxies) · [First-time setup](https://github.com/jnanadarshan/homevault/wiki/First-time-setup) · [Configuration](https://github.com/jnanadarshan/homevault/wiki/Configuration) |
| User guide | [Core concepts](https://github.com/jnanadarshan/homevault/wiki/Core-concepts) · [Items and photos](https://github.com/jnanadarshan/homevault/wiki/Items-and-photos) · [Finding things](https://github.com/jnanadarshan/homevault/wiki/Finding-things) · [Audits](https://github.com/jnanadarshan/homevault/wiki/Audits-and-missing-things) |
| Operations | [Backups and restore](https://github.com/jnanadarshan/homevault/wiki/Backups-and-restore) · [Security](https://github.com/jnanadarshan/homevault/wiki/Security-model) · [Troubleshooting](https://github.com/jnanadarshan/homevault/wiki/Troubleshooting) · [FAQ](https://github.com/jnanadarshan/homevault/wiki/FAQ) |
| API and project | [REST API](https://github.com/jnanadarshan/homevault/wiki/REST-API-reference) · [Architecture](https://github.com/jnanadarshan/homevault/wiki/Architecture) · [Development](https://github.com/jnanadarshan/homevault/wiki/Development) |

Wiki pages are generated from [docs/](docs/) and [wiki/](wiki/) by
`scripts/build-wiki.py`, so make changes there rather than in the wiki editor.

## Development

```bash
make install && make dev      # UI on http://localhost:5959
```

See [Development](docs/development/setup.md) and
[Contributing](docs/development/contributing.md). Please report vulnerabilities
privately through
[GitHub Security Advisories](https://github.com/jnanadarshan/homevault/security/advisories/new).

## License

[GNU Affero General Public License v3.0](LICENSE)
