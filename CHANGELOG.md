# Changelog

All notable changes to HomeVault are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Generated from the git history by `make changelog` — edit the commit messages,
not this file.

## [1.0.3] — 2026-12-08

### Fixed

- Allow PWA install behind Cloudflare Access and repair offline database (`96a46e4`)

## [1.0.2] — 2026-12-06

### Fixed

- Load icons reliably and stop the icon picker dropping clicks (`a1bef77`)

### Documentation

- Add a GitHub wiki generated from docs/ (`658e493`)

## [1.0.0] — 2026-12-05

First public release.

### Added

- Inventory organised as floors, rooms, shelves, boxes and items, with photos, quantities, prices, expiry and warranty dates
- Full-text search, and camera scanning of barcodes and QR box labels
- Floor plans, segments, categories, tags and low-stock alerts
- Room and shelf audits, with a list of missing items
- Scheduled backups with NAS and S3 copies, restore, and CSV import and export
- Optional login with roles, change history, and a REST API with read-only or read-write keys
- Installable web app with offline viewing
- Notice to admins when a newer release is out
- Container images for `linux/amd64` and `linux/arm64`
