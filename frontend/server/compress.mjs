// Writes .br, .zst and .gz copies of the static files, at settings too slow to
// use per request. Run after `next build`:  node server/compress.mjs <dir>...
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import zlib from "node:zlib";

const COMPRESSIBLE = new Set([".js", ".mjs", ".css", ".html", ".json", ".svg", ".txt", ".wasm", ".webmanifest"]);
const MIN_BYTES = 1024;

const encoders = {
    br: (data) => zlib.brotliCompressSync(data, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } }),
    zst: (data) => zlib.zstdCompressSync(data, { params: { [zlib.constants.ZSTD_c_compressionLevel]: 19 } }),
    gz: (data) => zlib.gzipSync(data, { level: 9 }),
};

let files = 0;
for (const root of process.argv.slice(2)) {
    for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile() || !COMPRESSIBLE.has(extname(entry.name))) continue;
        const path = join(entry.parentPath, entry.name);
        const data = readFileSync(path);
        if (data.length < MIN_BYTES) continue;
        for (const [suffix, encode] of Object.entries(encoders)) {
            const out = encode(data);
            if (out.length < data.length) writeFileSync(`${path}.${suffix}`, out);
        }
        files++;
    }
}
console.log(`pre-compressed ${files} files`);
