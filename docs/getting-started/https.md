# HTTPS and reverse proxies

The container serves **plain HTTP on port 5959**. Terminate TLS in front of it
with Nginx Proxy Manager, Caddy, Traefik, a Cloudflare Tunnel or similar. Point
the proxy at `http://<docker-host>:5959`. No special headers or WebSocket
settings are needed.

**HTTPS matters for two features.** Browsers only allow the **camera scanner**
and **installing the PWA** on a secure origin (HTTPS or `localhost`). Over plain
`http://192.168.x.x`, the app works, but those two features are unavailable.

Example Caddyfile:

```caddy
inventory.example.home {
    reverse_proxy 192.168.1.10:5959
}
```

> ⚠️ Login is **off until you turn it on** under Settings → Security. Read the [Security model](../security.md)
> before exposing it outside your LAN.
