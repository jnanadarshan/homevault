// Preloaded into the Next.js standalone server (`node -r`). Next compresses
// with gzip as it serves; this answers for static files that have a
// pre-compressed copy the browser accepts (brotli, zstd or gzip), and leaves
// every other request to Next.
"use strict";

const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const securityHeaders = require("./security-headers.json");

const ENCODINGS = { br: "br", zst: "zstd", gz: "gzip" };
const TYPES = {
    ".js": "application/javascript; charset=UTF-8",
    ".mjs": "application/javascript; charset=UTF-8",
    ".css": "text/css; charset=UTF-8",
    ".html": "text/html; charset=UTF-8",
    ".json": "application/json; charset=UTF-8",
    ".svg": "image/svg+xml",
    ".txt": "text/plain; charset=UTF-8",
    ".wasm": "application/wasm",
    ".webmanifest": "application/manifest+json",
};

/** Maps each URL that has compressed copies to them, smallest first. */
function index(root) {
    const files = new Map();
    const add = (dir, prefix, cacheControl) => {
        let entries;
        try {
            entries = fs.readdirSync(dir, { recursive: true, withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) {
            const type = TYPES[path.extname(entry.name)];
            if (!entry.isFile() || !type) continue;
            const file = path.join(entry.parentPath, entry.name);
            const variants = Object.entries(ENCODINGS)
                .map(([suffix, encoding]) => {
                    try {
                        return { encoding, file: `${file}.${suffix}`, stat: fs.statSync(`${file}.${suffix}`) };
                    } catch {
                        return null;
                    }
                })
                .filter(Boolean)
                .sort((a, b) => a.stat.size - b.stat.size);
            if (variants.length === 0) continue;
            const url = prefix + path.relative(dir, file).split(path.sep).map(encodeURIComponent).join("/");
            files.set(url, { type, cacheControl, variants });
        }
    };
    // Build output has content hashes in its names; files in public/ do not.
    add(path.join(root, ".next", "static"), "/_next/static/", "public, max-age=31536000, immutable");
    add(path.join(root, "public"), "/", "public, max-age=0");
    return files;
}

function accepted(header) {
    const names = new Set();
    for (const part of String(header || "").split(",")) {
        const [name, ...params] = part.trim().toLowerCase().split(";");
        if (name && !params.some((p) => /^\s*q=0(\.0*)?\s*$/.test(p))) names.add(name);
    }
    return names;
}

/** Answers the request if it can, and reports whether it did. */
function serve(files, req, res) {
    if (req.method !== "GET" && req.method !== "HEAD") return false;
    const entry = files.get(req.url.split("?")[0]);
    if (!entry || req.headers.range) return false;
    const wanted = accepted(req.headers["accept-encoding"]);
    const variant = entry.variants.find((v) => wanted.has(v.encoding));
    if (!variant) return false;

    const etag = `W/"${variant.stat.size.toString(16)}-${Math.floor(variant.stat.mtimeMs).toString(16)}-${variant.encoding}"`;
    for (const { key, value } of securityHeaders) res.setHeader(key, value);
    res.setHeader("Cache-Control", entry.cacheControl);
    res.setHeader("Vary", "Accept-Encoding");
    res.setHeader("ETag", etag);
    if (req.headers["if-none-match"] === etag) {
        res.writeHead(304).end();
        return true;
    }
    res.writeHead(200, {
        "Content-Type": entry.type,
        "Content-Encoding": variant.encoding,
        "Content-Length": variant.stat.size,
    });
    if (req.method === "HEAD") {
        res.end();
        return true;
    }
    fs.createReadStream(variant.file).on("error", () => res.destroy()).pipe(res);
    return true;
}

function install(root) {
    const files = index(root);
    if (files.size === 0) return;
    const emit = http.Server.prototype.emit;
    http.Server.prototype.emit = function (event, req, res) {
        if (event === "request" && serve(files, req, res)) return true;
        return emit.apply(this, arguments);
    };
}

module.exports = { index, serve, accepted };

// The standalone server sits one directory up from this one.
install(path.join(__dirname, ".."));
