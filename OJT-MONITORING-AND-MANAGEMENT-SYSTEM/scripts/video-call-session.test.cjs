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
  await a.session.handle(bSent[0]);          // a sees b's hello, replies and offers
  assert.deepEqual(aSent.map(m => m.type), ['hello', 'hello', 'offer']);
  await b.session.handle(aSent[0]);          // b sees a's hello and replies
  assert.deepEqual(bSent.map(m => m.type), ['hello', 'hello']);
  await b.session.handle(aSent[2]);          // offer -> answer
  assert.deepEqual(bSent.map(m => m.type), ['hello', 'hello', 'answer']);
  await a.session.handle(bSent[2]);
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

// Bug: the caller joins the room first (while ringing); its 'hello' reaches nobody. When the callee later joins and says hello,
// the caller never answered again, so if the CALLEE is the one who must offer (smaller user id) no offer was ever made and the
// caller stayed on "Calling..." forever. The real channel only delivers to people already in the room, so model that.
async function joinThroughRoom(firstIsOfferer) {
  const { VideoCallSession } = await mod();
  const room = new Map(); // userId -> session, filled when a session has started (= subscribed)
  const peers = {};
  const make = (userId, peerUserId) => {
    const pc = fakePeer();
    peers[userId] = pc;
    const session = new VideoCallSession({
      userId, peerUserId, createPeer: () => pc, onRemoteStream: () => {}, onConnection: () => {},
      send: message => { const other = room.get(peerUserId); if (other) queue.push(() => other.handle(message)); },
    });
    return session;
  };
  const queue = [];
  const drain = async () => { while (queue.length) await queue.shift()(); };
  const [firstId, secondId] = firstIsOfferer ? ['a-user', 'b-user'] : ['b-user', 'a-user'];
  const first = make(firstId, secondId); const second = make(secondId, firstId);
  const stream = { getTracks: () => ['t'] };
  first.start(stream); room.set(firstId, first); await drain();    // the caller is alone in the room
  second.start(stream); room.set(secondId, second); await drain();  // the callee answers later
  return peers;
}

for (const firstIsOfferer of [true, false]) {
  test(`both sides negotiate when the caller joins first and ${firstIsOfferer ? 'the caller' : 'the callee'} must offer`, async () => {
    const peers = await joinThroughRoom(firstIsOfferer);
    for (const [id, pc] of Object.entries(peers)) {
      const remote = pc.calls.filter(c => c[0] === 'remote').map(c => c[1]);
      assert.equal(remote.length, 1, `${id} must receive exactly one description`);
    }
    assert.deepEqual(peers['a-user'].calls.filter(c => c[0] === 'remote').map(c => c[1]), ['answer']);
    assert.deepEqual(peers['b-user'].calls.filter(c => c[0] === 'remote').map(c => c[1]), ['offer']);
  });
}

test('a hello is answered once and never answered again, so two peers cannot loop', async () => {
  const { VideoCallSession } = await mod();
  const sent = [];
  const session = new VideoCallSession({ userId: 'b-user', peerUserId: 'a-user', createPeer: fakePeer, send: m => sent.push(m), onRemoteStream() {}, onConnection() {} });
  session.start({ getTracks: () => [] });
  await session.handle({ type: 'hello' });
  await session.handle({ type: 'hello', reply: true });
  assert.deepEqual(sent, [{ type: 'hello' }, { type: 'hello', reply: true }]);
});

test('the screen is told when the other person has joined, so "Calling" can become "Connecting"', async () => {
  const { VideoCallSession } = await mod();
  const joined = [];
  const session = new VideoCallSession({ userId: 'b-user', peerUserId: 'a-user', createPeer: fakePeer, send() {}, onRemoteStream() {}, onConnection() {}, onPeerJoined: () => joined.push(1) });
  session.start({ getTracks: () => [] });
  await session.handle({ type: 'hello' });
  await session.handle({ type: 'hello', reply: true });
  assert.equal(joined.length, 1, 'reported once');
});
