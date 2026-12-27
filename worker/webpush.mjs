/** Web Push 보내기: 내용 암호화(aes128gcm)와 VAPID 서명 */
import { base64UrlToBytes } from './access.mjs';
import { toB64Url } from './session.mjs';

const encoder = new TextEncoder();
const RECORD_SIZE = 4096;
const JWT_HOURS = 12;
export const PUSH_TTL = 86_400;

const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

const rawPublicKey = (jwk) => concat(new Uint8Array([4]), base64UrlToBytes(jwk.x), base64UrlToBytes(jwk.y));

const ecJwk = ({ x, y, d }) => ({ kty: 'EC', crv: 'P-256', x, y, ...(d ? { d } : {}) });

export function parseVapidKey(text) {
  try {
    const jwk = JSON.parse(String(text ?? ''));
    if (jwk?.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.x || !jwk.y || !jwk.d) return null;
    return ecJwk(jwk);
  } catch {
    return null;
  }
}

export const vapidPublicKey = (jwk) => toB64Url(rawPublicKey(jwk));

/**
 * @param {Uint8Array} plaintext
 * @param {{ p256dh: string, auth: string }} keys
 * @param {{ salt?: Uint8Array, sender?: { x: string, y: string, d: string } }} [fixed]
 */
export async function encryptPayload(plaintext, keys, fixed = {}) {
  const uaPublic = base64UrlToBytes(keys.p256dh);
  const authSecret = base64UrlToBytes(keys.auth);
  const salt = fixed.salt ?? crypto.getRandomValues(new Uint8Array(16));
  let senderJwk = fixed.sender;
  if (!senderJwk) {
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    senderJwk = /** @type {{ x: string, y: string, d: string }} */ (await crypto.subtle.exportKey('jwk', pair.privateKey));
  }
  const senderPrivate = await crypto.subtle.importKey('jwk', ecJwk(senderJwk), { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const asPublic = rawPublicKey(senderJwk);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, senderPrivate, 256));

  const prkKey = await hmac(authSecret, ecdhSecret);
  const keyInfo = concat(encoder.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hmac(prkKey, concat(keyInfo, new Uint8Array([1])));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, encoder.encode('Content-Encoding: aes128gcm\0\x01'))).slice(0, 16);
  const nonce = (await hmac(prk, encoder.encode('Content-Encoding: nonce\0\x01'))).slice(0, 12);

  const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, concat(plaintext, new Uint8Array([2]))));
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, RECORD_SIZE);
  return concat(salt, size, new Uint8Array([asPublic.length]), asPublic, sealed);
}

export async function vapidAuthorization(endpoint, jwk, subject, now) {
  const header = toB64Url(encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + JWT_HOURS * 3600, sub: subject };
  const body = toB64Url(encoder.encode(JSON.stringify(claims)));
  const key = await crypto.subtle.importKey('jwk', ecJwk(jwk), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, encoder.encode(`${header}.${body}`));
  return `vapid t=${header}.${body}.${toB64Url(signature)}, k=${vapidPublicKey(jwk)}`;
}

/**
 * @param {{ endpoint: string, p256dh: string, auth: string }} subscription
 * @param {unknown} message
 * @param {{ jwk: { x: string, y: string, d: string }, subject: string, fetchImpl: typeof fetch, now: number }} options
 * @returns {Promise<number>}
 */
export async function sendPush(subscription, message, { jwk, subject, fetchImpl, now }) {
  const body = await encryptPayload(encoder.encode(JSON.stringify(message)), subscription);
  const res = await fetchImpl(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidAuthorization(subscription.endpoint, jwk, subject, now),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(PUSH_TTL),
      Urgency: 'normal',
    },
    body,
  });
  return res.status;
}
