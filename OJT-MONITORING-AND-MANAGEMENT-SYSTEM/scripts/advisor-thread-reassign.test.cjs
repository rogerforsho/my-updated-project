// Regression: after a reassignment the student's chat must open the CURRENT advisor's thread,
// not the previous advisor's (RLS still lets the student read every conversation they ever had).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadTs } = require('./ts-load.cjs');

// Like PostgREST: filters always apply before ordering and limiting, whatever the call order.
function fakeSupabase(tables) {
  const from = table => {
    const filters = []; let sort = null; let max = Infinity;
    const run = () => {
      let rows = (tables[table] ?? []).filter(r => filters.every(f => f(r)));
      if (sort) rows = [...rows].sort((a, b) => String(a[sort.col]).localeCompare(String(b[sort.col])) * (sort.asc ? 1 : -1));
      return rows.slice(0, max);
    };
    const q = {
      select: () => q,
      is: (col, v) => { filters.push(r => (r[col] ?? null) === v); return q; },
      eq: (col, v) => { filters.push(r => r[col] === v); return q; },
      order: (col, { ascending = true } = {}) => { sort = { col, asc: ascending }; return q; },
      limit: n => { max = n; return q; },
      maybeSingle: () => Promise.resolve({ data: run()[0] ?? null, error: null }),
      then: (ok, bad) => Promise.resolve({ data: run(), error: null }).then(ok, bad),
    };
    return q;
  };
  return { from, rpc: () => Promise.resolve({ data: true, error: null }) };
}

const load = tables => loadTs(path.join(__dirname, '..', 'apps/mobile/src/services/advisorChat.ts'), {
  '../lib/supabase': { supabase: fakeSupabase(tables) },
  '../lib/webBff': { postWebBff: async () => ({ data: null, error: null }) },
  '../lib/syncEngine': { isNetworkAvailable: async () => true },
  '../lib/chatOutbox': { listChatOutbox: async () => [], markChatOutboxRejected: async () => {}, removeChatOutboxItem: async () => {} },
});

const msg = (id, conv, content, at) => ({ message_id: id, conversation_id: conv, client_id: null, sender_user_id: 'x', content, kind: 'message', created_at: at });

test('after reassignment the student sees the new advisor, not the old advisor\'s thread', async () => {
  const { loadAdvisorThread } = load({
    advisor_students: [{ advisor_user_id: 'advisor-B', ended_at: null }],
    advisor_conversations: [{ conversation_id: 'conv-A', advisor_user_id: 'advisor-A', created_at: '2026-11-01' }],
    advisor_messages: [msg('m1', 'conv-A', 'hello from advisor A', '2026-11-02')],
  });
  const res = await loadAdvisorThread();
  assert.equal(res.error, null);
  assert.equal(res.data.has_advisor, true);
  assert.equal(res.data.conversation_id, null, 'the old advisor\'s conversation must not be shown');
  assert.deepEqual(res.data.messages, []);
});

test('the current advisor\'s thread is chosen even when an older advisor\'s thread is newer by creation', async () => {
  const { loadAdvisorThread } = load({
    advisor_students: [{ advisor_user_id: 'advisor-B', ended_at: null }],
    advisor_conversations: [
      { conversation_id: 'conv-A', advisor_user_id: 'advisor-A', created_at: '2026-12-01' },
      { conversation_id: 'conv-B', advisor_user_id: 'advisor-B', created_at: '2026-11-01' },
    ],
    advisor_messages: [msg('m1', 'conv-A', 'old', '2026-12-02'), msg('m2', 'conv-B', 'current', '2026-11-02')],
  });
  const res = await loadAdvisorThread();
  assert.equal(res.data.conversation_id, 'conv-B');
  assert.deepEqual(res.data.messages.map(m => m.content), ['current']);
});
