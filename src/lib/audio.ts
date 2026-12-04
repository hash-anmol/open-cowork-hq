// Ambient focus sounds and UI chimes, generated live with the Web Audio API (no files to download).

export type Track = 'off' | 'rain' | 'brown' | 'waves' | 'lofi' | 'cafe'
export const TRACKS: { id: Track; label: string; hint: string }[] = [
  { id: 'rain', label: 'Rainy window', hint: 'Soft rain and drips' },
  { id: 'lofi', label: 'Lo-fi desk', hint: 'Slow chords, vinyl crackle' },
  { id: 'brown', label: 'Deep hum', hint: 'Brown noise, blocks chatter' },
  { id: 'waves', label: 'Ocean', hint: 'Slow rolling waves' },
  { id: 'cafe', label: 'Coffee shop', hint: 'Warm room murmur' },
]

let ctx: AudioContext | null = null
let master: GainNode | null = null
let stopCurrent: (() => void) | null = null
let current: Track = 'off'
let volume = 0.5

function ac() {
  if (!ctx) {
    ctx = new AudioContext()
    master = ctx.createGain()
    master.gain.value = volume
    master.connect(ctx.destination)
  }
  if (ctx.state === 'suspended') ctx.resume()
  return ctx
}

function noiseBuffer(kind: 'white' | 'pink' | 'brown', seconds = 4) {
  const c = ac()
  const len = c.sampleRate * seconds
  const buf = c.createBuffer(2, len, c.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    let b0 = 0, b1 = 0, b2 = 0, last = 0
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1
      if (kind === 'white') d[i] = w * 0.5
      else if (kind === 'pink') {
        b0 = 0.997 * b0 + w * 0.029591
        b1 = 0.985 * b1 + w * 0.032534
        b2 = 0.95 * b2 + w * 0.048056
        d[i] = (b0 + b1 + b2 + w * 0.05) * 0.9
      } else {
        last = (last + 0.02 * w) / 1.02
        d[i] = last * 3.2
      }
    }
  }
  return buf
}

function loop(buf: AudioBuffer, dest: AudioNode) {
  const s = ac().createBufferSource()
  s.buffer = buf
  s.loop = true
  s.connect(dest)
  s.start()
  return s
}

function build(track: Track): () => void {
  const c = ac()
  const out = c.createGain()
  out.gain.value = 0
  out.gain.linearRampToValueAtTime(1, c.currentTime + 2)
  out.connect(master!)
  const nodes: AudioScheduledSourceNode[] = []
  const timers: number[] = []

  if (track === 'rain') {
    const f = c.createBiquadFilter()
    f.type = 'lowpass'
    f.frequency.value = 2600
    const g = c.createGain()
    g.gain.value = 0.55
    f.connect(g).connect(out)
    nodes.push(loop(noiseBuffer('pink'), f))
    const drip = () => {
      const o = c.createOscillator()
      const dg = c.createGain()
      o.frequency.value = 1400 + Math.random() * 2200
      dg.gain.setValueAtTime(0.0001, c.currentTime)
      dg.gain.exponentialRampToValueAtTime(0.05, c.currentTime + 0.005)
      dg.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.09)
      o.connect(dg).connect(out)
      o.start()
      o.stop(c.currentTime + 0.1)
      timers.push(window.setTimeout(drip, 80 + Math.random() * 600))
    }
    drip()
  }
  if (track === 'brown') {
    const g = c.createGain()
    g.gain.value = 0.7
    g.connect(out)
    nodes.push(loop(noiseBuffer('brown'), g))
  }
  if (track === 'waves') {
    const f = c.createBiquadFilter()
    f.type = 'lowpass'
    f.frequency.value = 900
    const g = c.createGain()
    g.gain.value = 0.3
    const lfo = c.createOscillator()
    lfo.frequency.value = 0.08
    const depth = c.createGain()
    depth.gain.value = 0.28
    lfo.connect(depth).connect(g.gain)
    f.connect(g).connect(out)
    nodes.push(loop(noiseBuffer('pink'), f), lfo)
    lfo.start()
  }
  if (track === 'cafe') {
    const f = c.createBiquadFilter()
    f.type = 'bandpass'
    f.frequency.value = 500
    f.Q.value = 0.7
    const g = c.createGain()
    g.gain.value = 0.9
    f.connect(g).connect(out)
    nodes.push(loop(noiseBuffer('pink'), f))
    const clink = () => {
      const o = c.createOscillator()
      const cg = c.createGain()
      o.type = 'triangle'
      o.frequency.value = 2400 + Math.random() * 1600
      cg.gain.setValueAtTime(0.0001, c.currentTime)
      cg.gain.exponentialRampToValueAtTime(0.025, c.currentTime + 0.004)
      cg.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.4)
      o.connect(cg).connect(out)
      o.start()
      o.stop(c.currentTime + 0.45)
      timers.push(window.setTimeout(clink, 2500 + Math.random() * 7000))
    }
    timers.push(window.setTimeout(clink, 3000))
  }
  if (track === 'lofi') {
    // vinyl crackle
    const hp = c.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = 3000
    const cg = c.createGain()
    cg.gain.value = 0.04
    hp.connect(cg).connect(out)
    nodes.push(loop(noiseBuffer('white'), hp))
    // warm chord pad, Dm9 - G13 - Cmaj9 - Am9
    const chords = [
      [146.83, 174.61, 220, 261.63, 329.63],
      [98, 174.61, 246.94, 329.63, 349.23],
      [130.81, 164.81, 196, 246.94, 293.66],
      [110, 164.81, 196, 261.63, 246.94],
    ]
    const lp = c.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 1200
    const pg = c.createGain()
    pg.gain.value = 0.09
    lp.connect(pg).connect(out)
    let i = 0
    const beat = 60 / 70
    const play = () => {
      const t = c.currentTime
      chords[i++ % chords.length].forEach((hz, k) => {
        const o = c.createOscillator()
        o.type = k === 0 ? 'sine' : 'triangle'
        o.frequency.value = hz
        o.detune.value = (Math.random() - 0.5) * 12
        const g = c.createGain()
        g.gain.setValueAtTime(0.0001, t)
        g.gain.exponentialRampToValueAtTime(k === 0 ? 0.9 : 0.45, t + 0.6)
        g.gain.exponentialRampToValueAtTime(0.0001, t + beat * 4)
        o.connect(g).connect(lp)
        o.start(t)
        o.stop(t + beat * 4 + 0.1)
      })
      // soft kick + brushed hat
      for (let b = 0; b < 4; b++) {
        const at = t + b * beat
        if (b % 2 === 0) {
          const k = c.createOscillator()
          const kg = c.createGain()
          k.frequency.setValueAtTime(110, at)
          k.frequency.exponentialRampToValueAtTime(45, at + 0.15)
          kg.gain.setValueAtTime(0.25, at)
          kg.gain.exponentialRampToValueAtTime(0.0001, at + 0.3)
          k.connect(kg).connect(out)
          k.start(at)
          k.stop(at + 0.32)
        }
        const h = c.createBufferSource()
        h.buffer = noiseBuffer('white', 0.1)
        const hf = c.createBiquadFilter()
        hf.type = 'highpass'
        hf.frequency.value = 7000
        const hg = c.createGain()
        const hat = at + beat / 2
        hg.gain.setValueAtTime(0.05, hat)
        hg.gain.exponentialRampToValueAtTime(0.0001, hat + 0.06)
        h.connect(hf).connect(hg).connect(out)
        h.start(hat)
      }
      timers.push(window.setTimeout(play, beat * 4 * 1000))
    }
    play()
  }

  return () => {
    timers.forEach(clearTimeout)
    const t = c.currentTime
    out.gain.cancelScheduledValues(t)
    out.gain.setValueAtTime(out.gain.value, t)
    out.gain.linearRampToValueAtTime(0, t + 0.8)
    window.setTimeout(() => {
      nodes.forEach((n) => {
        try {
          n.stop()
        } catch {
          /* already stopped */
        }
      })
      out.disconnect()
    }, 900)
  }
}

export const music = {
  get track() {
    return current
  },
  get volume() {
    return volume
  },
  play(track: Track) {
    stopCurrent?.()
    stopCurrent = null
    current = track
    if (track !== 'off') stopCurrent = build(track)
  },
  setVolume(v: number) {
    volume = v
    if (master && ctx) master.gain.setTargetAtTime(v, ctx.currentTime, 0.1)
  },
}

/** Short UI sounds. */
export function chime(kind: 'start' | 'break' | 'join' | 'ping' | 'win' | 'msg') {
  try {
    const c = ac()
    const notes: Record<typeof kind, number[]> = {
      start: [523.25, 659.25, 783.99],
      break: [783.99, 659.25, 523.25],
      join: [659.25, 987.77],
      ping: [880, 1174.66],
      win: [523.25, 659.25, 783.99, 1046.5],
      msg: [1046.5],
    }
    notes[kind].forEach((hz, i) => {
      const o = c.createOscillator()
      const g = c.createGain()
      o.type = 'sine'
      o.frequency.value = hz
      const t = c.currentTime + i * 0.11
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(0.18, t + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6)
      o.connect(g).connect(c.destination)
      o.start(t)
      o.stop(t + 0.65)
    })
  } catch {
    /* audio not allowed yet */
  }
}
