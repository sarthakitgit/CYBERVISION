// Bounded, per-instance fixed window limiter. No durable client identifiers.
import { createHash } from "node:crypto";
export const API_LIMIT = 8;
export const API_WINDOW = 60;
export const INSTANCE_LIMIT = 60;
export class RateLimiter {
  private readonly entries = new Map<string, number>();
  private window = -1;
  private total = 0;
  take(caller: string, now = Date.now()) {
    const window = Math.floor(now / (API_WINDOW * 1000));
    if (window !== this.window) {
      this.entries.clear();
      this.total = 0;
      this.window = window;
    }
    const hash = createHash("sha256").update(caller).digest("hex");
    const current = this.entries.get(hash) || 0;
    const remaining = Math.max(
      0,
      Math.min(API_LIMIT - current, INSTANCE_LIMIT - this.total),
    );
    const headers = {
      "RateLimit-Limit": String(API_LIMIT),
      "RateLimit-Remaining": String(Math.max(0, remaining - 1)),
      "RateLimit-Reset": String(
        Math.ceil(((window + 1) * API_WINDOW * 1000 - now) / 1000),
      ),
    };
    if (!remaining)
      return {
        allowed: false,
        headers: { ...headers, "Retry-After": headers["RateLimit-Reset"] },
      };
    this.entries.set(hash, current + 1);
    this.total++;
    return { allowed: true, headers };
  }
}
export const advancedLimiter = new RateLimiter();
