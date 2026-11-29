/** Time-sortable id: 10 chars of ms timestamp (base36) + 8 random chars. */
export function newId(): string {
  const time = Date.now().toString(36).padStart(10, "0");
  const rand = crypto.getRandomValues(new Uint8Array(6));
  return time + Array.from(rand, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 8);
}

export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function mediaUrl(origin: string, key: string): string {
  return new URL(`/media/${key}`, origin).href;
}
