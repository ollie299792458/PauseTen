export function parseCustomTargetUrl(rawUrl?: string): {
  iosScheme?: string;
  webFallbackUrl?: string;
} {
  const trimmed = rawUrl?.trim();
  if (!trimmed) {
    return {};
  }

  // http or https web URL
  if (/^https?:\/\//i.test(trimmed)) {
    return { webFallbackUrl: trimmed };
  }

  // Any URI scheme like spotify:, spotify://, mailto:, tel:, duolingo://, etc.
  // Must start with letter, followed by letters/numbers/+/-/. and a colon, with NO period before the colon
  const colonIndex = trimmed.indexOf(':');
  if (colonIndex > 0) {
    const schemePart = trimmed.substring(0, colonIndex);
    if (!schemePart.includes('.') && /^[a-zA-Z][a-zA-Z0-9+.-]*$/.test(schemePart)) {
      return { iosScheme: trimmed };
    }
  }

  // Bare domain or path (e.g. "open.spotify.com" or "duolingo.com") -> normalize to https://
  return { webFallbackUrl: `https://${trimmed}` };
}
