/** 브라우저 푸시용 VAPID 개인 키(JWK)를 새로 만들어 표준 출력으로 내보낸다 */
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
process.stdout.write(JSON.stringify({ kty, crv, x, y, d }));
