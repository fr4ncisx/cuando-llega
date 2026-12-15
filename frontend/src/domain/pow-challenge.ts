function hasLeadingZeroBits(bytes: Uint8Array, bits: number): boolean {
  const fullBytes = Math.floor(bits / 8);
  const remBits = bits % 8;
  if (fullBytes >= bytes.length) return false;
  for (let i = 0; i < fullBytes; i++) {
    if (bytes[i] !== 0) return false;
  }
  if (remBits === 0) return true;
  const mask = (0xff << (8 - remBits)) & 0xff;
  return ((bytes[fullBytes] ?? 0) & mask) === 0;
}

export async function solvePowChallenge(salt: string, difficulty: number): Promise<string> {
  if (typeof window === "undefined" || !window.crypto?.subtle) {
    throw new Error("crypto_unavailable");
  }
  const encoder = new TextEncoder();
  const safeDifficulty = Math.min(20, Math.max(8, difficulty));
  for (let nonce = 0; nonce < 2_000_000; nonce++) {
    const digest = await window.crypto.subtle.digest("SHA-256", encoder.encode(`${salt}:${nonce}`));
    if (hasLeadingZeroBits(new Uint8Array(digest), safeDifficulty)) {
      return String(nonce);
    }
  }
  throw new Error("pow_exhausted");
}
