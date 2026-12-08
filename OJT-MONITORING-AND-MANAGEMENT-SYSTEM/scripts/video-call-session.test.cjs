// Video Call browser session (ADR 0014): who offers, signalling order, ICE buffering, hang-up, quality.
const test = require('node:test');
const assert = require('node:assert/strict');

const mod = () => import('../apps/web/src/lib/video-call-session.ts');

function fakePeer() {
  const calls = [];
  const pc = {
    connectionState: 'new', calls,
    addTrack: t => calls.push(['addTrack', t]),
    createOffer: async () => ({ type: 'offer', sdp: 'OFFER' }),
    createAnswer: async () => ({ type: 'answer', sdp: 'ANSWER' }),
    setLocalDescription: async d => { calls.push(['local', d.type]); },
    setRemoteDescription: async d => { calls.push(['remote', d.type]); },
    addIceCandidate: async c => { calls.push(['ice', c]); },
    getStats: async () => ({ forEach: cb => (pc.reports ?? []).forEach(cb) }),
    close: () => calls.push(['close']),
    onicecandidate: null, ontrack: null, onconnectionstatechange: null,
  };
  return pc;
}
async function pair() {
  const { VideoCallSession } = await mod();
  const make = (userId, peerUserId, sent, states) => {
    const pc = fakePeer();
    const session = new VideoCallSession({ userId, peerUserId, createPeer: () => pc, send: m => sent.push(m), onRemoteStream: () => {}, onConnection: s => states.push(s) });
    return { pc, session };
  };
  const aSent = [], bSent = [], aStates = [], bStates = [];
  const a = make('a-user', 'b-user', aSent, aStates); // smaller id = offerer
  const b = make('b-user', 'a-user', bSent, bStates);
  const stream = { getTracks: () => ['t1', 't2'] };
  return { a, b, aSent, bSent, aStates, bStates, stream };
}

test('the participant with the smaller user id offers', async () => {
  const { isOfferer } = await mod();
  assert.equal(isOfferer('a-user', 'b-user'), true);
  assert.equal(isOfferer('b-user', 'a-user'), false);
});

test('hello, offer, answer and ICE connect two sessions regardless of who joins first', async () => {
  const { a, b, aSent, bSent, stream } = await pair();
  b.session.start(stream);                   // the answerer is in the room first
  a.session.start(stream);
  assert.deepEqual(aSent, [{ type: 'hello' }]);
  await a.session.handle(bSent[0]);          // a sees b's hello and offers
  assert.deepEqual(aSent.map(m => m.type), ['hello', 'offer']);
  await b.session.handle(aSent[0]);          // b sees a's hello, does not repeat its own
  assert.deepEqual(bSent.map(m => m.type), ['hello']);
  await b.session.handle(aSent[1]);          // offer -> answer
  assert.deepEqual(bSent.map(m => m.type), ['hello', 'answer']);
  await a.session.handle(bSent[1]);
  assert.deepEqual(a.pc.calls.filter(c => c[0] === 'remote'), [['remote', 'answer']]);
  assert.deepEqual(b.pc.calls.filter(c => c[0] === 'remote'), [['remote', 'offer']]);
  assert.equal(aSent.filter(m => m.type === 'offer').length, 1, 'only one offer, even if hello repeats');
  await a.session.handle({ type: 'hello' });
  assert.equal(aSent.filter(m => m.type === 'offer').length, 1);
});

test('ICE candidates that arrive before the remote description wait, then flush in order', async () => {
  const { b, bSent, stream } = await pair();
  b.session.start(stream);
  await b.session.handle({ type: 'ice', candidate: 'c1' });
  await b.session.handle({ type: 'ice', candidate: 'c2' });
  assert.equal(b.pc.calls.filter(c => c[0] === 'ice').length, 0);
  await b.session.handle({ type: 'offer', sdp: 'OFFER' });
  assert.deepEqual(b.pc.calls.filter(c => c[0] === 'ice').map(c => c[1]), ['c1', 'c2']);
  await b.session.handle({ type: 'ice', candidate: 'c3' });
  assert.equal(b.pc.calls.filter(c => c[0] === 'ice').length, 3);
  assert.equal(bSent.at(-1).type, 'answer');
});

test('an offer is ignored on the offering side and an unsolicited answer on the answering side', async () => {
  const { a, b, stream } = await pair();
  a.session.start(stream); b.session.start(stream);
  await a.session.handle({ type: 'offer', sdp: 'X' });
  await b.session.handle({ type: 'answer', sdp: 'X' });
  assert.equal(a.pc.calls.filter(c => c[0] === 'remote').length, 0);
  assert.equal(b.pc.calls.filter(c => c[0] === 'remote').length, 0);
});

test('hanging up tells the peer once; a peer bye ends the call without echoing', async () => {
  const { a, b, aSent, aStates, bSent, bStates, stream } = await pair();
  a.session.start(stream); b.session.start(stream);
  a.session.close(); a.session.close();
  assert.equal(aSent.filter(m => m.type === 'bye').length, 1);
  assert.ok(a.pc.calls.some(c => c[0] === 'close'));
  await b.session.handle({ type: 'bye' });
  assert.equal(bSent.filter(m => m.type === 'bye').length, 0);
  assert.equal(bStates.at(-1), 'ended');
  assert.equal(aStates[0], 'connecting');
});

test('connection state changes are reported', async () => {
  const { a, aStates, stream } = await pair();
  a.session.start(stream);
  for (const [state, expected] of [['connected', 'connected'], ['disconnected', 'poor'], ['failed', 'failed']]) {
    a.pc.connectionState = state; a.pc.onconnectionstatechange();
    assert.equal(aStates.at(-1), expected);
  }
});

test('quality: good, poor and very poor from round trip and packet loss', async () => {
  const { assessConnection, VideoCallSession } = await mod();
  assert.equal(assessConnection(0.1, 0.01), 'good');
  assert.equal(assessConnection(null, 0), 'good');
  assert.equal(assessConnection(0.9, 0), 'poor');
  assert.equal(assessConnection(0.1, 0.12), 'poor');
  assert.equal(assessConnection(2.5, 0), 'very_poor');
  assert.equal(assessConnection(0.1, 0.3), 'very_poor');
  const { a, stream } = await pair();
  a.session.start(stream);
  a.pc.reports = [{ type: 'candidate-pair', nominated: true, state: 'succeeded', currentRoundTripTime: 0.05 }, { type: 'inbound-rtp', packetsLost: 0, packetsReceived: 100 }];
  assert.equal(await a.session.sample(), 'good');
  a.pc.reports = [{ type: 'inbound-rtp', packetsLost: 40, packetsReceived: 160 }]; // +40 lost of +100 sent since last sample
  assert.equal(await a.session.sample(), 'very_poor');
});
