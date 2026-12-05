/** File types offered by photo pickers. Some platforms leave HEIC out of `image/*`. */
export const IMAGE_ACCEPT = "image/*,.heic,.heif";

/** HEIC/HEIF photos are converted by the server; most browsers cannot render them. */
export function isHeic(file: File): boolean {
    return /^image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
}

/** Stand-in preview for a HEIC file that has not been uploaded yet. */
export const HEIC_PREVIEW = `data:image/svg+xml;utf8,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#e5e7eb"/><text x="100" y="105" font-family="sans-serif" font-size="18" text-anchor="middle" fill="#374151">HEIC photo</text></svg>'
)}`;
