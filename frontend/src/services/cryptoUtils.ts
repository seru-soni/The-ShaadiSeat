/**
 * Cryptographic helpers for unpredictable, event-scoped invitation tokens.
 * Uses Web Crypto (available in modern browsers and Node 20+).
 */

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Generate a 256-bit unpredictable URL-safe token prefixed for readability. */
export function generateInvitationToken(): string {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  return `shd_${bytesToBase64Url(bytes)}`;
}

/** Compute SHA-256 hex digest for storing and comparing invitation tokens safely. */
export async function hashInvitationToken(rawToken: string): Promise<string> {
  const normalized = rawToken.trim();
  const encoded = new TextEncoder().encode(normalized);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  return bytesToHex(new Uint8Array(digest));
}
