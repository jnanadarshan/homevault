# ── Stage 1: Build Backend (CGO enabled for WebP encoding) ──────────────────
FROM golang:1.26-alpine AS backend-builder
RUN apk add --no-cache gcc musl-dev
WORKDIR /app
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ .
# The version is compiled in from /VERSION, so images built from source know it.
COPY VERSION /tmp/VERSION
RUN CGO_ENABLED=1 GOOS=linux go build -trimpath \
    -ldflags="-s -w -X main.version=$(tr -d '[:space:]' < /tmp/VERSION) -extldflags '-static'" \
    -o /homevault-backend-bin ./cmd/server/

# ── Stage 2: Build Frontend ──────────────────────────────────────────────────
FROM node:26-alpine AS frontend-builder
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --ignore-scripts
COPY frontend/ .
ENV NEXT_PUBLIC_API_URL=/api
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build
# Belt-and-braces: `images: { unoptimized: true }` means the Next image
# optimizer is never reachable, and it is the only thing that requires sharp
# (lazily). Drop sharp + its libvips payload even if the file tracer still
# copies them into the standalone output. This must happen in this stage: an
# `rm` after the COPY would leave the files in the earlier image layer.
RUN rm -rf .next/standalone/node_modules/sharp .next/standalone/node_modules/@img
# Font metrics (4 MB) are only read by next/font while building.
RUN rm -f .next/standalone/node_modules/next/dist/server/capsize-font-metrics.json
# Brotli, zstd and gzip copies of the static files (see server/precompressed.cjs).
RUN node server/compress.mjs .next/static public

# ── Stage 3: Final minimal runtime image ────────────────────────────────────
# Plain Alpine plus its nodejs package, without npm and the rest of the official
# Node image. Keep the Node major in step with the frontend-builder stage:
# Alpine 3.25 ships Node 26.
FROM alpine:3.25

# Release version, passed in by the Makefile push targets as
# `--build-arg VERSION=$(cat VERSION)`.
ARG VERSION=0.0.0
ENV APP_VERSION=${VERSION}
LABEL org.opencontainers.image.title="HomeVault" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.source="https://github.com/jnanadarshan/homevault"

# Only what we truly need at runtime:
#   nodejs           – runs the Next.js standalone server
#   ca-certificates  – HTTPS for outbound requests (image download-from-URL)
#   cifs-utils       – SMB/CIFS NAS mounts for backup feature
#   libheif-tools    – heif-convert, to accept HEIC photos (iPhone default)
#   nfs-utils        – NFS NAS mounts
#   su-exec          – run the app as an unprivileged user
#   libavif-apps     – avifenc, for IMAGE_FORMAT=avif (about 10 MB; build with
#                      --build-arg WITH_AVIF=false to leave it out)
# TLS is terminated upstream (Nginx Proxy Manager / Cloudflare); the container
# speaks plain HTTP on :5959 and needs no reverse proxy or cert tooling.
ARG WITH_AVIF=true
RUN apk upgrade --no-cache \
    && apk add --no-cache nodejs ca-certificates cifs-utils nfs-utils libheif-tools su-exec \
    && if [ "$WITH_AVIF" = "true" ]; then apk add --no-cache libavif-apps; fi \
    && rm -rf /var/cache/apk/*

WORKDIR /app

# Copy backend binary (statically-linked, no external deps needed)
COPY --from=backend-builder /homevault-backend-bin .

# Copy frontend standalone build
COPY --from=frontend-builder /app/.next/standalone ./frontend/
COPY --from=frontend-builder /app/.next/static ./frontend/.next/static
COPY --from=frontend-builder /app/public ./frontend/public
COPY --from=frontend-builder /app/server ./frontend/server

# Copy runtime entrypoint
COPY entrypoint.sh ./entrypoint.sh
RUN sed -i 's/\r$//' ./entrypoint.sh && chmod +x ./entrypoint.sh \
    && mkdir -p /data/backups \
    # No program in the image may raise privileges.
    && find / -xdev -type f -perm /6000 -exec chmod a-s {} +

# Environment defaults — all paths point into /homevault so they land on the
# host-mounted volume (./data:/homevault) and survive container updates.
ENV DB_PATH=/homevault/db/homevault.db
ENV IMAGES_PATH=/homevault/images
ENV BACKUP_PATH=/homevault/backups
ENV DATA_PATH=/homevault
ENV BACKEND_PORT=59234
ENV BIND_ADDR=127.0.0.1
# The user the backend runs as; it owns the files in the data volume.
ENV PUID=1000
ENV PGID=1000
ENV BACKEND_URL=http://127.0.0.1:59234
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

EXPOSE 5959

# Goes through the Next.js proxy, so it fails if either process or the database
# is unavailable.
HEALTHCHECK --interval=60s --timeout=5s --start-period=30s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:${PORT:-5959}/api/proxy/health || exit 1

ENTRYPOINT ["sh","./entrypoint.sh"]
