/**
 * Memastikan target redirect setelah login adalah path internal yang aman
 * sehingga mencegah celah open redirect ke domain eksternal.
 */
export function sanitizeRedirectPath(
	next: string | null | undefined,
	fallback = '/dashboard'
): string {
	if (!next) {
		return fallback;
	}

	const trimmed = next.trim();
	if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
		return fallback;
	}

	return trimmed;
}
