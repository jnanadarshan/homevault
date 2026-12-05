import { NextRequest, NextResponse } from 'next/server';
import { forwardToBackend, isStaticAssetPath, safeSegment } from '@/lib/backend-proxy';

// Entry point for external apps: /api/external/<path>. The backend requires a
// valid API key for everything under it, so this path can be exposed through a
// reverse proxy while the rest of HomeVault stays behind a login.

async function handler(
    request: NextRequest,
    { params }: { params: Promise<{ path: string[] }> }
) {
    const segments = (await params).path.map(safeSegment);
    if (segments.some((s) => s === null)) {
        return NextResponse.json({ message: 'invalid path' }, { status: 400 });
    }
    const path = segments.join('/');
    const prefix = isStaticAssetPath(path) ? '/api/external/v1/files' : '/api/external/v1';
    return forwardToBackend(request, `${prefix}/${path}`, ['authorization', 'x-api-key']);
}

export { handler as GET, handler as POST, handler as PUT, handler as DELETE };
