import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

// Admin access is off unless ADMIN_TOKEN is set to a long random value 
const MIN_TOKEN_LENGTH = 32;

export function adminEnabled(): boolean {
  return (process.env.ADMIN_TOKEN?.length ?? 0) >= MIN_TOKEN_LENGTH;
}

// True when the request carries `Authorization: Bearer <ADMIN_TOKEN>` (compared in constant time)
export function isAdmin(request: Request): boolean {
  if (!adminEnabled()) return false;
  const sent = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!sent) return false;
  // Hash both sides so the comparison is constant-time regardless of length.
  const a = createHash("sha256").update(sent).digest();
  const b = createHash("sha256").update(process.env.ADMIN_TOKEN!).digest();
  return timingSafeEqual(a, b);
}
