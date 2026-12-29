/**
 * Normalize the YarnGPT secret as supplied through deployment configuration.
 * Render environment values should normally contain the raw token, but strip
 * accidental surrounding whitespace or a copied "Bearer " prefix so that the
 * Authorization header is never sent as "Bearer Bearer ...".
 */
export function getYarnGptApiKey(value: string | undefined = process.env.YARNGPT_API_KEY): string | null {
  const normalized = String(value ?? "").trim().replace(/^Bearer\s+/i, "").trim();
  return normalized.length > 0 ? normalized : null;
}
