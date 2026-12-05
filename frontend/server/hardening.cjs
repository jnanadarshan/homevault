// Preloaded into the Next.js standalone server (`node -r`), in front of every
// request.
//
//   TRUST_PROXY=true   keep the X-Forwarded-For a reverse proxy sent. Otherwise
//                      it is replaced by the peer's address, so that a client
//                      cannot pose as others to get around the rate limits.
//   ALLOWED_HOSTS      comma separated host names to answer to. Refusing other
//                      names stops DNS rebinding. Loopback is always allowed.
"use strict";

const http = require("node:http");

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

function hostName(header) {
    return String(header || "").trim().toLowerCase().replace(/:\d*$/, "");
}

function options(env) {
    return {
        trustProxy: String(env.TRUST_PROXY || "").toLowerCase() === "true",
        allowedHosts: new Set(String(env.ALLOWED_HOSTS || "").split(",").map(hostName).filter(Boolean)),
    };
}

/** Adjusts the request, or answers it and reports that it did. */
function guard(config, req, res) {
    if (config.allowedHosts.size > 0) {
        const name = hostName(req.headers.host);
        if (!config.allowedHosts.has(name) && !LOOPBACK.has(name)) {
            res.writeHead(421, { "Content-Type": "text/plain" }).end("Unknown host name (see ALLOWED_HOSTS)\n");
            return true;
        }
    }
    if (!config.trustProxy) req.headers["x-forwarded-for"] = req.socket.remoteAddress || "";
    return false;
}

function install(config) {
    const emit = http.Server.prototype.emit;
    http.Server.prototype.emit = function (event, req, res) {
        if (event === "request" && guard(config, req, res)) return true;
        return emit.apply(this, arguments);
    };
}

module.exports = { guard, options };

install(options(process.env));
