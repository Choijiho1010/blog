/** 네이버·구글·GitHub OAuth 로그인 */

const form = (data) => new URLSearchParams(data);

export const PROVIDERS = {
  naver: {
    idKey: 'NAVER_CLIENT_ID',
    secretKey: 'NAVER_CLIENT_SECRET',
    authorizeUrl: ({ clientId, redirectUri, state }) =>
      `https://nid.naver.com/oauth2.0/authorize?${form({ response_type: 'code', client_id: clientId, redirect_uri: redirectUri, state })}`,
    async exchange({ code, state, clientId, clientSecret, fetchImpl }) {
      const res = await fetchImpl('https://nid.naver.com/oauth2.0/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form({ grant_type: 'authorization_code', client_id: clientId, client_secret: clientSecret, code, state }),
      });
      const data = await res.json();
      if (!data.access_token) throw new Error('네이버 토큰을 받지 못했다');
      const me = await (await fetchImpl('https://openapi.naver.com/v1/nid/me', { headers: { Authorization: `Bearer ${data.access_token}` } })).json();
      if (me.resultcode !== '00' || !me.response?.id) throw new Error('네이버 프로필을 받지 못했다');
      return { id: String(me.response.id), name: me.response.nickname || '', avatar: me.response.profile_image || '' };
    },
  },
  google: {
    idKey: 'GOOGLE_CLIENT_ID',
    secretKey: 'GOOGLE_CLIENT_SECRET',
    authorizeUrl: ({ clientId, redirectUri, state }) =>
      `https://accounts.google.com/o/oauth2/v2/auth?${form({ response_type: 'code', client_id: clientId, redirect_uri: redirectUri, scope: 'openid profile', state, prompt: 'select_account' })}`,
    async exchange({ code, clientId, clientSecret, redirectUri, fetchImpl }) {
      const res = await fetchImpl('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form({ grant_type: 'authorization_code', client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri }),
      });
      const data = await res.json();
      if (!data.access_token) throw new Error('구글 토큰을 받지 못했다');
      const me = await (await fetchImpl('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${data.access_token}` } })).json();
      if (!me.sub) throw new Error('구글 프로필을 받지 못했다');
      return { id: String(me.sub), name: me.name || me.given_name || '', avatar: me.picture || '' };
    },
  },
  github: {
    idKey: 'GH_OAUTH_CLIENT_ID',
    secretKey: 'GH_OAUTH_CLIENT_SECRET',
    authorizeUrl: ({ clientId, redirectUri, state }) =>
      `https://github.com/login/oauth/authorize?${form({ client_id: clientId, redirect_uri: redirectUri, state, allow_signup: 'true' })}`,
    async exchange({ code, clientId, clientSecret, redirectUri, fetchImpl }) {
      const res = await fetchImpl('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri }),
      });
      const data = await res.json();
      if (!data.access_token) throw new Error('GitHub 토큰을 받지 못했다');
      const me = await (
        await fetchImpl('https://api.github.com/user', {
          headers: { Authorization: `Bearer ${data.access_token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'blog-comments' },
        })
      ).json();
      if (!me.id) throw new Error('GitHub 프로필을 받지 못했다');
      return { id: String(me.id), name: me.name || me.login || '', avatar: me.avatar_url || '' };
    },
  },
};

export function enabledProviders(env) {
  if (!env.SESSION_SECRET || !env.COMMENTS) return [];
  return Object.entries(PROVIDERS)
    .filter(([, p]) => env[p.idKey] && env[p.secretKey])
    .map(([key]) => key);
}
