// Peer-to-peer video room. Supabase Realtime carries the handshake; media flows device to device,
// or through a free public relay when a strict network blocks a direct path.
import type { RealtimeChannel } from '@supabase/supabase-js'
import { freshChannel, supabase } from './supabase'

const STUN: RTCIceServer[] = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }]

// Relay servers (TURN) come from our own /api/turn so no secret ships in the page.
// A relay costs bandwidth, so it is a last resort: every call tries a direct path first and only
// switches to the relay when that fails. Relayed calls also run at a capped bitrate.
let relayCache: { at: number; servers: RTCIceServer[] } | null = null
async function relayServers(): Promise<RTCIceServer[] | null> {
  if (relayCache && Date.now() - relayCache.at < 3_000_000) return relayCache.servers
  try {
    const r = await fetch('/api/turn', { cache: 'no-store' })
    if (!r.ok) return null // not configured, or this month's budget is used up
    const j = (await r.json()) as { iceServers?: RTCIceServer[] }
    if (!j.iceServers?.length) return null
    relayCache = { at: Date.now(), servers: j.iceServers }
    return relayCache.servers
  } catch {
    return null
  }
}

const RELAY_CAMERA_BPS = 450_000
const RELAY_SCREEN_BPS = 1_200_000
const RELAY_AUDIO_BPS = 32_000
const DIRECT_TRIES_MS = 8000

type Media = { camera: boolean; screen: boolean }
type Signal =
  | { type: 'hello'; from: string; to?: string }
  | { type: 'bye'; from: string }
  | { type: 'media'; from: string; media: Media }
  | { type: 'sdp'; from: string; to: string; sdp: RTCSessionDescriptionInit; relay?: boolean }
  | { type: 'ice'; from: string; to: string; cand: RTCIceCandidateInit }

export type RemotePeer = { stream: MediaStream; camera: boolean; screen: boolean; state: RTCPeerConnectionState }
export type RemoteStreams = Record<string, RemotePeer>

export class Mesh {
  private ch: RealtimeChannel | null = null
  private pcs = new Map<string, RTCPeerConnection>()
  private streams = new Map<string, MediaStream>()
  private media = new Map<string, Media>()
  private pendingIce = new Map<string, RTCIceCandidateInit[]>()
  private audio: MediaStreamTrack | null = null
  private cam: MediaStreamTrack | null = null
  private screen: MediaStreamTrack | null = null
  private micWanted = false
  private micAllowed = false
  private beat: number | undefined
  private closed = false
  private relayOn = new Set<string>()
  private initiated = new Set<string>()
  private usageSeen = new Map<string, number>()
  private usageTimer: number | undefined
  private readonly roomKey: string
  private readonly me: string
  private readonly onChange: (s: RemoteStreams) => void
  onScreenEnded: () => void = () => {}

  constructor(roomKey: string, me: string, onChange: (s: RemoteStreams) => void) {
    this.roomKey = roomKey
    this.me = me
    this.onChange = onChange
  }

  async join() {
    const ch = await freshChannel(`rtc-${this.roomKey}`, { config: { broadcast: { self: false } } })
    if (this.closed) return supabase.removeChannel(ch)
    this.ch = ch
    ch.on('broadcast', { event: 'sig' }, ({ payload }) => this.onSignal(payload as Signal).catch(() => {}))
    await new Promise<void>((res) =>
      ch.subscribe((s) => {
        if (s === 'SUBSCRIBED') res()
      }),
    )
    this.hello()
    // Keep saying hello: anyone who joined late, reconnected or dropped gets a fresh connection.
    this.beat = window.setInterval(() => this.hello(), 8000)
    this.usageTimer = window.setInterval(() => void this.reportUsage(), 60_000)
  }

  leave() {
    this.closed = true
    clearInterval(this.beat)
    clearInterval(this.usageTimer)
    void this.reportUsage()
    this.send({ type: 'bye', from: this.me })
    this.pcs.forEach((pc) => pc.close())
    this.pcs.clear()
    this.streams.clear()
    this.audio?.stop()
    this.cam?.stop()
    this.screen?.stop()
    if (this.ch) supabase.removeChannel(this.ch)
    this.ch = null
  }

  /** Mic can only be live when the room allows it AND the person turned it on. */
  setMicState(allowed: boolean, wanted: boolean) {
    this.micAllowed = allowed
    this.micWanted = wanted
    if (this.audio) this.audio.enabled = allowed && wanted
  }

  async enableMic() {
    if (this.audio) return true
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
      this.audio = s.getAudioTracks()[0]
      this.audio.enabled = this.micAllowed && this.micWanted
      this.pcs.forEach((pc) => this.attach(pc))
      return true
    } catch {
      return false
    }
  }

  async setCamera(on: boolean): Promise<MediaStream | null> {
    if (!on) {
      this.cam?.stop()
      this.cam = null
    } else {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24 } } })
        this.cam = s.getVideoTracks()[0]
      } catch {
        this.cam = null
      }
    }
    this.pcs.forEach((pc) => this.attach(pc))
    this.announce()
    return this.cam ? new MediaStream([this.cam]) : null
  }

  /** Screen share takes over the video slot; the camera comes back when it stops. */
  async setScreen(on: boolean): Promise<MediaStream | null> {
    if (!on) {
      this.screen?.stop()
      this.screen = null
    } else {
      try {
        const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15 } }, audio: false })
        this.screen = s.getVideoTracks()[0]
        this.screen.contentHint = 'detail'
        this.screen.onended = () => {
          this.screen = null
          this.pcs.forEach((pc) => this.attach(pc))
          this.announce()
          this.onScreenEnded()
        }
      } catch {
        this.screen = null
      }
    }
    this.pcs.forEach((pc) => this.attach(pc))
    this.announce()
    return this.screen ? new MediaStream([this.screen]) : null
  }

  get sharing() {
    return !!this.screen
  }

  private outVideo() {
    return this.screen ?? this.cam
  }
  private myMedia(): Media {
    return { camera: !!this.cam, screen: !!this.screen }
  }
  private announce() {
    this.send({ type: 'media', from: this.me, media: this.myMedia() })
  }
  private hello() {
    this.send({ type: 'hello', from: this.me })
  }
  private send(sig: Signal) {
    this.ch?.send({ type: 'broadcast', event: 'sig', payload: sig })
  }
  private emit() {
    const out: RemoteStreams = {}
    for (const [id, stream] of this.streams) {
      const m = this.media.get(id) ?? { camera: false, screen: false }
      out[id] = { stream, camera: m.camera, screen: m.screen, state: this.pcs.get(id)?.connectionState ?? 'new' }
    }
    this.onChange(out)
  }

  private attach(pc: RTCPeerConnection) {
    for (const t of pc.getTransceivers()) {
      const kind = t.receiver.track.kind
      if (t.direction !== 'sendrecv') t.direction = 'sendrecv'
      t.sender.replaceTrack(kind === 'audio' ? this.audio : this.outVideo()).catch(() => {})
    }
  }

  private peer(id: string, initiator: boolean) {
    let pc = this.pcs.get(id)
    if (pc) return pc
    const useRelay = this.relayOn.has(id) && !!relayCache
    pc = new RTCPeerConnection({ iceServers: useRelay ? [...STUN, ...relayCache!.servers] : STUN })
    if (initiator) this.initiated.add(id)
    else this.initiated.delete(id)
    this.pcs.set(id, pc)
    const stream = new MediaStream()
    this.streams.set(id, stream)
    pc.ontrack = (e) => {
      if (!stream.getTracks().includes(e.track)) stream.addTrack(e.track)
      e.track.onunmute = () => this.emit()
      e.track.onmute = () => this.emit()
      this.emit()
    }
    pc.onicecandidate = (e) => {
      if (e.candidate) this.send({ type: 'ice', from: this.me, to: id, cand: e.candidate.toJSON() })
    }
    pc.onconnectionstatechange = () => {
      const st = pc!.connectionState
      if (st === 'connected') {
        this.announce()
        this.capRelayed(id)
      }
      if (st === 'failed' && this.initiated.has(id) && !this.relayOn.has(id)) void this.escalate(id)
      else if (st === 'failed' || st === 'closed') this.drop(id)
      else this.emit()
    }
    if (initiator) {
      pc.addTransceiver('audio', { direction: 'sendrecv' })
      pc.addTransceiver('video', { direction: 'sendrecv' })
      this.attach(pc)
      pc.createOffer()
        .then((o) => pc!.setLocalDescription(o))
        .then(() => this.send({ type: 'sdp', from: this.me, to: id, sdp: pc!.localDescription!.toJSON(), relay: useRelay }))
        .catch(() => this.drop(id))
    }
    if (initiator && !useRelay) {
      const mine = pc
      window.setTimeout(() => {
        if (this.pcs.get(id) === mine && mine.connectionState !== 'connected') void this.escalate(id)
      }, DIRECT_TRIES_MS)
    }
    this.emit()
    return pc
  }

  /** Direct path did not work: retry this one peer through the relay (if configured and under budget). */
  private async escalate(id: string) {
    if (this.relayOn.has(id) || this.closed) return this.drop(id)
    const servers = await relayServers()
    if (!servers || this.closed) return this.drop(id)
    this.relayOn.add(id)
    this.pcs.get(id)?.close()
    this.pcs.delete(id)
    this.streams.delete(id)
    this.pendingIce.delete(id)
    if (this.me < id) this.peer(id, true)
    else this.emit()
  }

  /** Keep relayed calls cheap: low bitrate camera, modest screen share, narrow-band audio. */
  private capRelayed(id: string) {
    if (!this.relayOn.has(id)) return
    const pc = this.pcs.get(id)
    if (!pc) return
    for (const t of pc.getTransceivers()) {
      const snd = t.sender
      const params = snd.getParameters()
      if (!params.encodings?.length) params.encodings = [{}]
      const audio = t.receiver.track.kind === 'audio'
      params.encodings[0].maxBitrate = audio ? RELAY_AUDIO_BPS : this.screen ? RELAY_SCREEN_BPS : RELAY_CAMERA_BPS
      if (!audio && !this.screen) params.encodings[0].scaleResolutionDownBy = 2
      snd.setParameters(params).catch(() => {})
    }
  }

  /** Count bytes that went through the relay and add them to this month's tally (both directions, so we over-count). */
  private async reportUsage() {
    let delta = 0
    for (const id of this.relayOn) {
      const pc = this.pcs.get(id)
      if (!pc) continue
      try {
        const stats = await pc.getStats()
        let total = 0
        stats.forEach((r) => {
          if (r.type !== 'candidate-pair' || !r.nominated || r.state !== 'succeeded') return
          const l = stats.get(r.localCandidateId)
          const rm = stats.get(r.remoteCandidateId)
          if (l?.candidateType === 'relay' || rm?.candidateType === 'relay') total += (r.bytesSent ?? 0) + (r.bytesReceived ?? 0)
        })
        delta += Math.max(0, total - (this.usageSeen.get(id) ?? 0))
        this.usageSeen.set(id, total)
      } catch {
        /* peer went away */
      }
    }
    if (delta > 0) await supabase.rpc('add_relay_usage', { p_bytes: Math.round(delta) })
  }

  private drop(id: string) {
    this.pcs.get(id)?.close()
    this.pcs.delete(id)
    this.streams.delete(id)
    this.pendingIce.delete(id)
    this.usageSeen.delete(id)
    this.emit()
  }

  private async onSignal(s: Signal) {
    if (s.from === this.me) return
    if ('to' in s && s.to && s.to !== this.me) return
    if (s.type === 'bye') {
      this.media.delete(s.from)
      return this.drop(s.from)
    }
    if (s.type === 'media') {
      this.media.set(s.from, s.media)
      return this.emit()
    }
    if (s.type === 'hello') {
      const pc = this.pcs.get(s.from)
      if (pc && pc.connectionState !== 'failed' && pc.connectionState !== 'closed') {
        // Already talking. If they asked directly, they lost us: start over.
        if (s.to === this.me && pc.connectionState !== 'connected' && pc.connectionState !== 'connecting') this.drop(s.from)
        else return
      }
      // The lower id makes the offer; the other side says hello back so it can.
      if (this.me < s.from) this.peer(s.from, true)
      else this.send({ type: 'hello', from: this.me, to: s.from })
      this.announce()
      return
    }
    if (s.type === 'sdp') {
      if (s.sdp.type === 'offer' && this.pcs.has(s.from)) this.drop(s.from)
      if (s.sdp.type === 'offer') {
        if (s.relay && (await relayServers())) this.relayOn.add(s.from)
        else if (!s.relay) this.relayOn.delete(s.from)
      }
      const pc = this.peer(s.from, false)
      await pc.setRemoteDescription(s.sdp)
      for (const c of this.pendingIce.get(s.from) ?? []) await pc.addIceCandidate(c).catch(() => {})
      this.pendingIce.delete(s.from)
      if (s.sdp.type === 'offer') {
        this.attach(pc)
        const a = await pc.createAnswer()
        await pc.setLocalDescription(a)
        this.send({ type: 'sdp', from: this.me, to: s.from, sdp: pc.localDescription!.toJSON() })
      }
      return
    }
    if (s.type === 'ice') {
      const pc = this.pcs.get(s.from)
      // Candidates can arrive before the offer does. Hold them until it lands.
      if (!pc || !pc.remoteDescription) {
        const q = this.pendingIce.get(s.from) ?? []
        q.push(s.cand)
        this.pendingIce.set(s.from, q)
        return
      }
      await pc.addIceCandidate(s.cand).catch(() => {})
    }
  }
}
