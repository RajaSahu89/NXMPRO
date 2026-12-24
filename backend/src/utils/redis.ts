// Upstash Redis for rate limits. Without REDIS_URL, limits are kept in memory.
import Redis from 'ioredis';
import type { Options, Store } from 'express-rate-limit';

const url = process.env.REDIS_URL;
const redis = url ? new Redis(url, { maxRetriesPerRequest: 1, connectTimeout: 5000 }) : null;
redis?.on('error', (e) => console.error('Redis error:', e.message));

export const limitStore = (prefix: string): Store | undefined => {
  if (!redis) return undefined;
  let windowMs = 900000;
  const k = (key: string) => `rl:${prefix}:${key}`;
  return {
    init: (o: Options) => { windowMs = o.windowMs; },
    increment: async (key: string) => {
      const res = await redis.multi().set(k(key), 0, 'PX', windowMs, 'NX').incr(k(key)).pttl(k(key)).exec();
      if (!res || res[1][0]) throw new Error('Redis rate limit failed');
      return { totalHits: Number(res[1][1]), resetTime: new Date(Date.now() + Number(res[2][1])) };
    },
    decrement: async (key: string) => { await redis.decr(k(key)); },
    resetKey: async (key: string) => { await redis.del(k(key)); },
  };
};
