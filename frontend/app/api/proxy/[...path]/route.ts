import { NextRequest, NextResponse } from 'next/server';
import { forwardToBackend, isStaticAssetPath, MAX_RESTORE_BODY, safeSegment } from '@/lib/backend-proxy';

// What the backend needs for the session and to refuse cross-site requests.
const SESSION_HEADERS = ['cookie', 'origin', 'sec-fetch-site', 'x-forwarded-host'];

/**
 * A restore may be hundreds of megabytes, all held in memory. Ask the backend
 * first whether this caller may restore at all.
 */
async function mayRestore(request: NextRequest): Promise<boolean> {
    const status = await forwardToBackend(new NextRequest(new URL('/', request.url), {
        headers: request.headers,
    }), '/api/v1/auth/status', SESSION_HEADERS);
    if (!status.ok) return false;
    const auth = await status.json() as { enabled: boolean; authenticated: boolean; role?: string };
    return !auth.enabled || (auth.authenticated && auth.role === 'admin');
}

// Proxy used by the web app itself: /api/proxy/<path> → /api/v1/<path>.
async function handler(
    request: NextRequest,
    { params }: { params: Promise<{ path: string[] }> }
) {
    const segments = (await params).path.map(safeSegment);
    if (segments.some((s) => s === null)) {
        return NextResponse.json({ message: 'invalid path' }, { status: 400 });
    }
    const path = segments.join('/');
    let maxBody: number | undefined;
    if (request.method === 'POST' && path === 'backups/restore') {
        if (!(await mayRestore(request))) {
            return NextResponse.json({ message: 'you may not restore backups' }, { status: 403 });
        }
        maxBody = MAX_RESTORE_BODY;
    }
    return forwardToBackend(request, isStaticAssetPath(path) ? `/${path}` : `/api/v1/${path}`, SESSION_HEADERS, maxBody);
}

export { handler as GET, handler as POST, handler as PUT, handler as DELETE };
