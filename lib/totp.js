// Zero-dependency RFC 6238 TOTP (6 digits, 30s step, HMAC-SHA1) for admin 2FA.
'use strict';
const crypto = require('node:crypto');

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SEC = 30;

function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(str) {
  const clean = String(str || '').toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0, value = 0;
  const out = [];
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function generateSecret(bytes = 20) {
  return base32Encode(crypto.randomBytes(bytes));
}

function hotp(keyBuf, counter) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', keyBuf).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = ((hmac[offset] & 0x7f) << 24)
    | ((hmac[offset + 1] & 0xff) << 16)
    | ((hmac[offset + 2] & 0xff) << 8)
    | (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

function totpCode(secret, atMs = Date.now()) {
  const key = base32Decode(secret);
  if (!key || !key.length) return null;
  const step = Math.floor(atMs / 1000 / STEP_SEC);
  return { code: hotp(key, step), step };
}

function verifyTotp(secret, input, { now = Date.now(), window = 1, lastStep = null } = {}) {
  const clean = String(input || '').replace(/[\s-]/g, '');
  if (!/^\d{6}$/.test(clean)) return { ok: false };
  const key = base32Decode(secret);
  if (!key || !key.length) return { ok: false };
  const currentStep = Math.floor(now / 1000 / STEP_SEC);
  const target = Buffer.from(clean);
  for (let delta = -window; delta <= window; delta++) {
    const step = currentStep + delta;
    if (lastStep !== null && step <= lastStep) continue;
    const expected = Buffer.from(hotp(key, step));
    if (crypto.timingSafeEqual(target, expected)) return { ok: true, step };
  }
  return { ok: false };
}

function totpUri({ secret, account, issuer = 'Carpe Diem Admin' }) {
  const label = `${issuer}:${account}`;
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: String(STEP_SEC),
  });
  return `otpauth://totp/${encodeURIComponent(label)}?${params.toString()}`;
}

module.exports = { generateSecret, base32Encode, base32Decode, totpCode, verifyTotp, totpUri, STEP_SEC };
