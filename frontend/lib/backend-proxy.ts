import { NextRequest, NextResponse } from 'next/server';

const BACKEND_URL = process.env.BACKEND_URL || 'http://127.0.0.1:59234';

// The whole body is held in memory, so it is bounded before it is read. The
// backend applies tighter limits per route.
const MAX_BODY = 25 * 1024 * 1024;
export const MAX_RESTORE_BODY = 520 * 1024 * 1024;

/**
 * Re-encodes a path segment, rejecting anything that could climb out of the
 * intended prefix once the backend URL is normalised.
 */
export function safeSegment(segment: string): string | null {
    let decoded: string;
    try {
        decoded = decodeURIComponent(segment);
    } catch {
        return null;
    }
    if (decoded === '' || decoded === '.' || decoded === '..' || /[/\\]/.test(decoded)) return null;
    return encodeURIComponent(decoded);
}

/** Reads the request body, giving up (null) as soon as it passes the limit. */
async function readBody(request: NextRequest, limit: number): Promise<Buffer<ArrayBuffer> | null> {
    if (Number(request.headers.get('content-length') ?? 0) > limit) return null;
    if (!request.body) return Buffer.alloc(0);
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = request.body.getReader();
    for (;;) {
        const { done, value } = await reader.read();
        if (done) return Buffer.concat(chunks);
        size += value.byteLength;
        if (size > limit) {
            await reader.cancel();
            return null;
        }
        chunks.push(value);
    }
}

/** Forwards a request to the Go backend, passing only the listed headers on. */
export async function forwardToBackend(
    request: NextRequest,
    backendPath: string,
    forwardHeaders: string[] = [],
    maxBody: number = MAX_BODY,
) {
    const url = new URL(backendPath, BACKEND_URL);

    // Forward query parameters
    request.nextUrl.searchParams.forEach((value, key) => {
        url.searchParams.set(key, value);
    });

    const headers: Record<string, string> = {};
    // x-forwarded-for lets the backend rate limit each caller separately; the
    // protocol decides whether the session cookie is marked Secure.
    for (const name of ['content-type', 'x-forwarded-for', 'x-forwarded-proto', ...forwardHeaders]) {
        const value = request.headers.get(name);
        if (value) headers[name] = value;
    }
    // The bytes are passed on unchanged, so uploads keep their multipart
    // boundary. (Streaming needs duplex:'half' and is unreliable in Next.js.)
    let body: BodyInit | null = null;
    if (request.method !== 'GET' && request.method !== 'HEAD') {
        body = await readBody(request, maxBody);
        if (body === null) {
            return NextResponse.json({ message: 'request too large' }, { status: 413 });
        }
    }

    try {
        const res = await fetch(url.toString(), {
            method: request.method,
            headers,
            body,
        });

        const responseHeaders = new Headers();
        res.headers.forEach((value, key) => {
            if (key.toLowerCase() !== 'transfer-encoding') {
                // append: a response may carry several Set-Cookie headers.
                responseHeaders.append(key, value);
            }
        });

        // Some backend responses (e.g. 204 No Content) must not include a body
        if (res.status === 204) {
            return new NextResponse(null, {
                status: res.status,
                statusText: res.statusText,
                headers: responseHeaders,
            });
        }

        const data = await res.arrayBuffer();
        return new NextResponse(data, {
            status: res.status,
            statusText: res.statusText,
            headers: responseHeaders,
        });
    } catch (error) {
        console.error('Proxy error:', error);
        return NextResponse.json(
            { message: 'Backend server is not reachable. Make sure the Go backend is running (see BACKEND_URL / BACKEND_PORT).' },
            { status: 502 }
        );
    }
}

export function isStaticAssetPath(path: string) {
    return path.startsWith('images/items/') ||
        path.startsWith('images/containers/') ||
        path.startsWith('maps/floors/');
}
