import { argon2id } from "@noble/hashes/argon2";
import { randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Replaces Core's `identity/infrastructure/password-hasher.ts` in the Worker bundle.
 *
 * Native argon2 cannot load on Workers and runtime-compiled WASM is forbidden, so this is a
 * pure-JS argon2id with EXACTLY Core's parameters (m=19456 KiB, t=2, p=1) and the standard PHC
 * string format. Hashes made on Node verify here and vice versa, so existing passwords keep
 * working. It costs about 0.6 s of CPU per hash/verify, which is why sign-in is rate limited
 * before any hashing (MFM's RateLimiter) and why the Worker needs the Paid plan.
 */

const PARAMS = { m: 19_456, t: 2, p: 1 };
const SALT_BYTES = 16;
const HASH_BYTES = 32;

const b64 = (bytes) => Buffer.from(bytes).toString("base64").replace(/=+$/, "");
const unb64 = (s) => new Uint8Array(Buffer.from(s, "base64"));

function parse(hash) {
  const m = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(hash);
  if (!m) return null;
  return { m: Number(m[1]), t: Number(m[2]), p: Number(m[3]), salt: unb64(m[4]), hash: unb64(m[5]) };
}

export const argon2Hasher = {
  async hash(plain) {
    const salt = new Uint8Array(randomBytes(SALT_BYTES));
    const out = argon2id(plain, salt, { ...PARAMS, dkLen: HASH_BYTES });
    return `$argon2id$v=19$m=${PARAMS.m},t=${PARAMS.t},p=${PARAMS.p}$${b64(salt)}$${b64(out)}`;
  },
  async verify(hash, plain) {
    try {
      const h = parse(hash);
      if (!h) return false;
      const out = argon2id(plain, h.salt, { m: h.m, t: h.t, p: h.p, dkLen: h.hash.length });
      return out.length === h.hash.length && timingSafeEqual(out, h.hash);
    } catch {
      return false;
    }
  },
  needsRehash(hash) {
    const h = parse(hash);
    return !h || h.m < PARAMS.m || h.t < PARAMS.t || h.p !== PARAMS.p;
  },
};
