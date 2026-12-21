/**
 * Normalisasi URL dasar situs (mis. PUBLIC_SITE_URL atau window.location.origin)
 * agar aman dipakai pada tautan check-in dan generator QR.
 * Mengembalikan null bila kosong atau bukan URL http/https yang valid.
 */
export function normalizeSiteUrl(rawUrl: string | null | undefined): string | null {
	if (!rawUrl) {
		return null;
	}

	const trimmed = rawUrl.trim();
	if (!trimmed) {
		return null;
	}

	try {
		const parsed = new URL(trimmed);
		if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
			return null;
		}
		if (parsed.username || parsed.password) {
			return null;
		}

		const normalizedPath = parsed.pathname.replace(/\/+$/, '');
		return `${parsed.origin}${normalizedPath}`;
	} catch {
		return null;
	}
}

/**
 * Membangun tautan check-in peserta `/e/<code>` dengan prioritas:
 * 1. `configuredSiteUrl` (PUBLIC_SITE_URL)
 * 2. `fallbackOrigin` (origin saat ini)
 * 3. Path relatif `/e/<code>` jika keduanya tidak tersedia
 */
export function resolveJoinUrl(
	eventCode: string,
	configuredSiteUrl?: string | null,
	fallbackOrigin?: string | null
): string {
	const cleanCode = eventCode.trim().toUpperCase();
	const relativePath = `/e/${encodeURIComponent(cleanCode)}`;
	const base = normalizeSiteUrl(configuredSiteUrl) ?? normalizeSiteUrl(fallbackOrigin);
	return base ? `${base}${relativePath}` : relativePath;
}
