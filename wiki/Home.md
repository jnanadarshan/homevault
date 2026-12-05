# HomeVault wiki

**A self-hosted home inventory that tells you what you own and exactly where it is.**

HomeVault models your home the way it is: **floors → rooms → shelves → boxes →
items**. It runs as one Docker container with one data volume, on `amd64` and
`arm64`, including a Raspberry Pi.

![HomeVault dashboard](https://raw.githubusercontent.com/jnanadarshan/homevault/main/docs/assets/screenshots/dashboard.png)

## Start in a minute

```bash
docker run -d --name homevault --restart unless-stopped \
  -p 5959:5959 \
  -e PUID=1000 -e PGID=1000 \
  -v "$PWD/data:/homevault" \
  -v /etc/localtime:/etc/localtime:ro \
  ghcr.io/jnanadarshan/homevault:latest
```

Open `http://localhost:5959`. For the hardened Compose file, see
[Quick start](Quick-start).

> ⚠️ Login is **off until you turn it on** under Settings → Security. Until then,
> keep HomeVault on a trusted network. See the [Security model](Security-model).

## I want to…

| Task | Page |
|---|---|
| Install or update HomeVault | [Installation](Installation) |
| Set up rooms, boxes and the first items | [First-time setup](First-time-setup) |
| Use the camera scanner or install the phone app | [HTTPS and reverse proxies](HTTPS-and-reverse-proxies) |
| Label boxes with QR codes | [Barcodes, QR codes and labels](Barcodes-QR-codes-and-labels) |
| Find something | [Finding things](Finding-things) |
| Check a room against the records | [Audits and missing things](Audits-and-missing-things) |
| Import a spreadsheet | [Import, export and Master Data](Import-export-and-Master-Data) |
| Protect my data | [Backups and restore](Backups-and-restore) |
| Change ports, paths or limits | [Configuration](Configuration) |
| Script it or connect another app | [REST API overview](REST-API-overview) |
| Fix a problem | [Troubleshooting](Troubleshooting) and [FAQ](FAQ) |
| Work on the code | [Development](Development) and [Contributing and releases](Contributing-and-releases) |

## Elsewhere

- [Documentation website](https://jnanadarshan.github.io/homevault/)
- [Releases](https://github.com/jnanadarshan/homevault/releases)
- [Issues](https://github.com/jnanadarshan/homevault/issues)
- [Report a vulnerability privately](https://github.com/jnanadarshan/homevault/security/advisories/new)
