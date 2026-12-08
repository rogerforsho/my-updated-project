// Browser side of a one-to-one Video Call (ADR 0014). Plain WebRTC between two people; the signalling messages travel over a
// private Supabase Realtime broadcast channel that only the two participants may use. No framework imports so tests can load it.

export type SignalMessage =
  | { type: 'hello'; reply?: boolean }
  | { type: 'offer'; sdp: string }
  | { type: 'answer'; sdp: string }
  | { type: 'ice'; candidate: unknown }
  | { type: 'bye' };

export type CallConnection = 'connecting' | 'connected' | 'poor' | 'failed' | 'ended';

/** Minimal slice of RTCPeerConnection we rely on, so tests can supply a fake. */
export interface PeerLike {
  connectionState: string;
  addTrack(track: unknown, stream: unknown): unknown;
  createOffer(): Promise<{ type: string; sdp?: string }>;
  createAnswer(): Promise<{ type: string; sdp?: string }>;
  setLocalDescription(description: { type: string; sdp?: string }): Promise<void>;
  setRemoteDescription(description: { type: string; sdp?: string }): Promise<void>;
  addIceCandidate(candidate: unknown): Promise<void>;
  getStats(): Promise<{ forEach(callback: (report: Record<string, unknown>) => void): void }>;
  close(): void;
  onicecandidate: ((event: { candidate: unknown }) => void) | null;
  ontrack: ((event: { streams: unknown[] }) => void) | null;
  onconnectionstatechange: (() => void) | null;
}

export interface SessionOptions {
  userId: string;
  peerUserId: string;
  createPeer: () => PeerLike;
  send: (message: SignalMessage) => void;
  onRemoteStream: (stream: unknown) => void;
  onConnection: (state: CallConnection) => void;
  /** Fired once, when the other person's first hello arrives (they are in the room). */
  onPeerJoined?: () => void;
}

/** The participant with the smaller user id makes the offer, so both sides always agree who does. */
export const isOfferer = (userId: string, peerUserId: string) => userId < peerUserId;

/** Round trip above 0.8 s or more than 10% packet loss is "poor"; above 2 s or 25% loss is "very poor" (drop video). */
export function assessConnection(rttSeconds: number | null, lossRatio: number): 'good' | 'poor' | 'very_poor' {
  if ((rttSeconds ?? 0) > 2 || lossRatio > 0.25) return 'very_poor';
  if ((rttSeconds ?? 0) > 0.8 || lossRatio > 0.1) return 'poor';
  return 'good';
}

export class VideoCallSession {
  private pc: PeerLike | null = null;
  private pendingIce: unknown[] = [];
  private remoteSet = false;
  private madeOffer = false;
  private peerJoined = false;
  private closed = false;
  private lastLost = 0;
  private lastReceived = 0;

  private readonly options: SessionOptions;

  constructor(options: SessionOptions) { this.options = options; }

  start(localStream: { getTracks(): unknown[] }) {
    const pc = this.options.createPeer();
    this.pc = pc;
    for (const track of localStream.getTracks()) pc.addTrack(track, localStream);
    pc.onicecandidate = (event) => { if (event.candidate) this.options.send({ type: 'ice', candidate: event.candidate }); };
    pc.ontrack = (event) => { if (event.streams[0]) this.options.onRemoteStream(event.streams[0]); };
    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      if (state === 'connected') this.options.onConnection('connected');
      else if (state === 'disconnected') this.options.onConnection('poor');
      else if (state === 'failed') this.options.onConnection('failed');
    };
    this.options.onConnection('connecting');
    this.options.send({ type: 'hello' });
  }

  async handle(message: SignalMessage) {
    const pc = this.pc;
    if (!pc || this.closed) return;
    if (message.type === 'hello') {
      if (!this.peerJoined) { this.peerJoined = true; this.options.onPeerJoined?.(); }
      // Answer every first-hand hello (not a reply) so a peer that joined after us learns we are here; replies are never answered, so no loop.
      if (!message.reply) this.options.send({ type: 'hello', reply: true });
      if (isOfferer(this.options.userId, this.options.peerUserId) && !this.madeOffer) {
        this.madeOffer = true;
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        this.options.send({ type: 'offer', sdp: offer.sdp ?? '' });
      }
    } else if (message.type === 'offer') {
      if (isOfferer(this.options.userId, this.options.peerUserId)) return; // never accept an offer on the offering side
      await pc.setRemoteDescription({ type: 'offer', sdp: message.sdp });
      await this.flushIce();
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this.options.send({ type: 'answer', sdp: answer.sdp ?? '' });
    } else if (message.type === 'answer') {
      if (!isOfferer(this.options.userId, this.options.peerUserId) || !this.madeOffer) return;
      await pc.setRemoteDescription({ type: 'answer', sdp: message.sdp });
      await this.flushIce();
    } else if (message.type === 'ice') {
      if (this.remoteSet) await pc.addIceCandidate(message.candidate);
      else this.pendingIce.push(message.candidate);
    } else if (message.type === 'bye') {
      this.close(false);
      this.options.onConnection('ended');
    }
  }

  private async flushIce() {
    this.remoteSet = true;
    const queued = this.pendingIce.splice(0);
    for (const candidate of queued) await this.pc?.addIceCandidate(candidate);
  }

  /** One quality sample: round trip of the selected candidate pair and packet loss since the last sample. */
  async sample(): Promise<'good' | 'poor' | 'very_poor'> {
    if (!this.pc || this.closed) return 'good';
    let rtt: number | null = null; let lost = 0; let received = 0;
    (await this.pc.getStats()).forEach((report) => {
      if (report.type === 'candidate-pair' && report.nominated && report.state === 'succeeded' && typeof report.currentRoundTripTime === 'number') rtt = report.currentRoundTripTime;
      if (report.type === 'inbound-rtp') { lost += Number(report.packetsLost ?? 0); received += Number(report.packetsReceived ?? 0); }
    });
    const dLost = Math.max(0, lost - this.lastLost); const dReceived = Math.max(0, received - this.lastReceived);
    this.lastLost = lost; this.lastReceived = received;
    return assessConnection(rtt, dLost + dReceived > 0 ? dLost / (dLost + dReceived) : 0);
  }

  /** Hang up. Tells the peer unless the peer already said bye. */
  close(notifyPeer = true) {
    if (this.closed) return;
    this.closed = true;
    if (notifyPeer) this.options.send({ type: 'bye' });
    if (this.pc) { this.pc.onicecandidate = null; this.pc.ontrack = null; this.pc.onconnectionstatechange = null; this.pc.close(); }
  }
}
