import IORedis from "ioredis";

let _redis: IORedis | null = null;

/**
 * Lazy Redis connection — only created when first called at runtime.
 * Prevents connection attempts during Next.js static page generation.
 */
export function getRedis(): IORedis {
  if (!_redis) {
    const url = process.env.REDIS_URL || "redis://localhost:6379";
    _redis = new IORedis(url, { maxRetriesPerRequest: null });
  }
  return _redis;
}
