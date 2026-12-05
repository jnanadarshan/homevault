# API server only, without the web app. Releases are built from /Dockerfile.
#
#   docker build --build-arg VERSION="$(cat VERSION)" -t homevault-api backend

# Build stage. CGO is needed for WebP encoding.
FROM golang:1.26-alpine AS builder

RUN apk add --no-cache gcc musl-dev
WORKDIR /app

COPY go.mod go.sum ./
RUN go mod download

COPY . .
# Without a version the server does not check for updates.
ARG VERSION=""
RUN CGO_ENABLED=1 GOOS=linux go build -trimpath \
    -ldflags="-s -w -X main.version=${VERSION} -extldflags '-static'" \
    -o /homevault-server ./cmd/server/

# Runtime stage
FROM alpine:3.25

RUN apk upgrade --no-cache \
    && apk add --no-cache ca-certificates \
    && rm -rf /var/cache/apk/*

RUN addgroup -S homevault && adduser -S homevault -G homevault

WORKDIR /app

COPY --from=builder /homevault-server .

RUN mkdir -p /data/images /data/backups && chown -R homevault:homevault /data

USER homevault

ENV BIND_ADDR=0.0.0.0
ENV BACKEND_PORT=59234
ENV DB_PATH=/data/homevault.db
ENV IMAGES_PATH=/data/images
ENV BACKUP_PATH=/data/backups
ENV DATA_PATH=/data

EXPOSE 59234

CMD ["./homevault-server"]
