/** Cloudflare Access 로그인 토큰(JWT) 검증 */

const textDecoder = new TextDecoder();

export function base64UrlToBytes(value) {
  const b64 = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

function decodeJson(part) {
  return JSON.parse(textDecoder.decode(base64UrlToBytes(part)));
}

/**
 * @param {Request} request
 * @param {Record<string, string | undefined>} env
 * @param {{ fetchImpl?: typeof fetch, now?: number }} [options]
 * @returns {Promise<{ ok: true, email: string } | { ok: false, error: string }>}
 */
export async function verifyAccess(request, env, { fetchImpl = fetch, now = Date.now() } = {}) {
  if (env.DEV_ALLOW_NO_ACCESS === '1') return { ok: true, email: 'local-dev' };
  const team = env.ACCESS_TEAM_DOMAIN;
  const aud = env.ACCESS_AUD;
  if (!team || !aud) return { ok: false, error: 'Access 설정(ACCESS_TEAM_DOMAIN, ACCESS_AUD)이 비어 있다' };

  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) return { ok: false, error: 'Access 토큰이 없다' };
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, error: 'Access 토큰 형식이 틀렸다' };

  let header;
  let payload;
  try {
    header = decodeJson(parts[0]);
    payload = decodeJson(parts[1]);
  } catch {
    return { ok: false, error: 'Access 토큰을 읽을 수 없다' };
  }
  if (header.alg !== 'RS256') return { ok: false, error: '지원하지 않는 서명 방식' };

  const res = await fetchImpl(`https://${team}/cdn-cgi/access/certs`);
  if (!res.ok) return { ok: false, error: `Access 인증서를 받지 못했다(${res.status})` };
  const { keys = [] } = await res.json();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) return { ok: false, error: 'Access 인증서에 맞는 키가 없다' };

  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    base64UrlToBytes(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  if (!valid) return { ok: false, error: 'Access 토큰 서명이 맞지 않다' };

  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audiences.includes(aud)) return { ok: false, error: 'Access 토큰의 대상(aud)이 다르다' };
  if (payload.iss !== `https://${team}`) return { ok: false, error: 'Access 토큰의 발급자가 다르다' };
  if (typeof payload.exp !== 'number' || payload.exp * 1000 <= now) return { ok: false, error: 'Access 토큰이 만료됐다' };

  const allowed = (env.ALLOWED_EMAILS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const email = String(payload.email ?? '').toLowerCase();
  if (allowed.length && !allowed.includes(email)) return { ok: false, error: '허용된 계정이 아니다' };
  return { ok: true, email };
}
