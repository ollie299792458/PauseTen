export function parseCustomTargetUrl(rawUrl?: string): {
  iosScheme?: string;
  webFallbackUrl?: string;
} {
  const trimmed = rawUrl?.trim();
  if (!trimmed) {
    return {};
  }

  if (/^https?:\/\//i.test(trimmed)) {
    return { webFallbackUrl: trimmed };
  }

  // Custom app scheme like spotify:// or babbel://
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    return { iosScheme: trimmed };
  }

  // Bare domain or path (e.g. "open.spotify.com" or "duolingo.com") -> normalize to https://
  return { webFallbackUrl: `https://${trimmed}` };
}
