---
hide:
  - navigation
  - toc
---

<div class="hv-hero" markdown>

# HomeVault

**A self-hosted home inventory that tells you what you own and exactly where it is.**

Catalog everything from the drill in the garage to the spare HDMI cable in the
office drawer. Find it again in seconds from your phone. Your data stays on your
own hardware.

[Get started](getting-started/quick-start.md){ .md-button .md-button--primary }
[Explore the features](features.md){ .md-button }

</div>

![HomeVault dashboard with segments, containers and inventory totals](assets/screenshots/dashboard.png){ .hv-shot }

## Why HomeVault?

Most of us own far more than we can remember, and the stuff we need is always in
"one of the boxes in the garage". HomeVault models your home the way it actually
is: **floors → rooms → shelves → boxes → items**. Every item knows its full
location path, for example
`Ground Floor › Garage › Shelf B › Box GR-07 › Christmas lights`.

<div class="grid cards" markdown>

-   :material-package-variant-closed:{ .lg .middle } **One container, one volume**

    No external database, cache or message broker.

-   :material-raspberry-pi:{ .lg .middle } **Raspberry Pi friendly**

    Handles thousands of items and photos on ARM64, and [writes little to
    disk](SSD_OPTIMIZATION.md).

-   :material-cellphone:{ .lg .middle } **Mobile first**

    [Install it as an app](guide/mobile.md), [scan labels](guide/scanning.md)
    and take photos straight into an item.

-   :material-lock:{ .lg .middle } **Private by design**

    No telemetry and no cloud account. The only call home is a daily
    [update check](security.md#update-checks), which you can turn off. Read the
    [security model](security.md) before exposing it.

</div>

## Run it in a minute

```bash
docker run -d --name homevault --restart unless-stopped \
  -p 5959:5959 \
  -e PUID=1000 -e PGID=1000 \
  -v "$PWD/data:/homevault" \
  -v /etc/localtime:/etc/localtime:ro \
  ghcr.io/jnanadarshan/homevault:latest
```

Then open `http://localhost:5959`. See [Quick start](getting-started/quick-start.md)
for Docker Compose and demo data.

## Find your way around

<div class="grid cards" markdown>

-   :material-rocket-launch: **[Get started](getting-started/quick-start.md)**

    Install, set up HTTPS, configure and update.

-   :material-book-open-variant: **[User guide](guide/concepts.md)**

    Items, containers, search, segments, floor plans and CSV.

-   :material-backup-restore: **[Operations](backups.md)**

    Backups, restore, security and troubleshooting.

-   :material-api: **[REST API](api-overview.md)**

    Script it with API keys and the OpenAPI description.

-   :material-sitemap: **[Architecture](development/architecture.md)**

    How the Go API, Next.js app and SQLite fit together.

-   :material-source-pull: **[Contribute](development/contributing.md)**

    Development setup, checks and releases.

</div>
