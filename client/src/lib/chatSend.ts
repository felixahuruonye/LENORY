/**
 * The Send button used to pass its click event into the chat handler.
 * A non-string override must be ignored so the typed draft is what gets sent.
 */
export function resolveOutgoingMessage(override: unknown, draft: string): string {
  return typeof override === "string" ? override : draft;
}

/** True only when the preview must forget a previously valid live URL. */
export function shouldDropPreviewUrl(status: number | null, code?: string | null): boolean {
  if (status === 404) return true;
  return code === "SESSION_ENDED";
}
