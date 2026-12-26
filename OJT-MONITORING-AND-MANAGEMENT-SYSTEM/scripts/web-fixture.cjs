// Runs the real apps/web/middleware.ts against a fake Supabase session.
// user: the auth user (null = signed out); profile: the profiles row the middleware reads (role, account_status, ...).
const { loadTs } = require('./ts-load.cjs');

function webFixture({ profile, user = null, production = false } = {}) {
  const { NextRequest, NextResponse } = require('next/server');
  const { middleware } = loadTs('apps/web/middleware.ts', {
    'next/server': { NextResponse },
    '@supabase/ssr': { createServerClient() { return {
      auth: { async getUser() { return { data: { user } }; } },
      from() { return { select() { return this; }, eq() { return this; },
        async single() { return { data: profile ?? null, error: null }; } }; },
    }; } },
  }, { globals: {
    setTimeout, clearTimeout, Date, Buffer, URL, crypto: require('node:crypto').webcrypto, Headers,
    process: { env: {
      NODE_ENV: production ? 'production' : 'test',
      NEXT_PUBLIC_SUPABASE_URL: 'https://test.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-key',
    } },
  } });
  return (url, headers) => middleware(new NextRequest(url, { headers }));
}

/** A signed-in, active account of the given role. */
const signedIn = role => webFixture({ user: { id: `${role.toLowerCase()}-1` }, profile: { role, account_status: 'active' } });

module.exports = { webFixture, signedIn };
