export interface RateLimitRule {
  capacity: number;
  refillMs: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterMs: number;
}

interface Bucket {
  tokens: number;
  lastRefillAt: number;
}

export class TokenBucketRateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly now: () => number;

  constructor(options: { now?: () => number } = {}) {
    this.now = options.now ?? Date.now;
  }

  take(key: string, rule: RateLimitRule): RateLimitDecision {
    const now = this.now();
    const bucket = this.refill(key, rule, now);

    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      return {
        allowed: true,
        retryAfterMs: 0
      };
    }

    return {
      allowed: false,
      retryAfterMs: Math.max(1, rule.refillMs - (now - bucket.lastRefillAt))
    };
  }

  check(key: string, rule: RateLimitRule): RateLimitDecision {
    const now = this.now();
    const bucket = this.refill(key, rule, now);

    if (bucket.tokens >= 1) {
      return {
        allowed: true,
        retryAfterMs: 0
      };
    }

    return {
      allowed: false,
      retryAfterMs: Math.max(1, rule.refillMs - (now - bucket.lastRefillAt))
    };
  }

  clear(): void {
    this.buckets.clear();
  }

  private refill(key: string, rule: RateLimitRule, now: number): Bucket {
    const existing = this.buckets.get(key);
    if (!existing) {
      const bucket = {
        tokens: rule.capacity,
        lastRefillAt: now
      };
      this.buckets.set(key, bucket);
      return bucket;
    }

    const elapsed = now - existing.lastRefillAt;
    if (elapsed >= rule.refillMs) {
      const refillCount = Math.floor(elapsed / rule.refillMs);
      existing.tokens = Math.min(rule.capacity, existing.tokens + refillCount);
      existing.lastRefillAt += refillCount * rule.refillMs;
    }

    return existing;
  }
}

export const defaultRateLimiter = new TokenBucketRateLimiter();

export const DEFAULT_RATE_LIMITS = {
  detectByIp: {
    capacity: 1,
    refillMs: 30_000
  },
  runByIp: {
    capacity: 6,
    refillMs: 10 * 60_000
  },
  runByBaseUrl: {
    capacity: 6,
    refillMs: 10 * 60_000
  },
  probeByIp: {
    capacity: 1,
    refillMs: 10_000
  }
} satisfies Record<string, RateLimitRule>;
