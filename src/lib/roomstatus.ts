/** A status you set while you are inside a block, so the people in it know why you are quiet or away. */
export type RoomStatus = {
  emoji: string
  text: string
  /** Pauses your work timer until you clear it. */
  pause: boolean
  since: number
}

export const PRESETS: Omit<RoomStatus, 'since'>[] = [
  { emoji: '☕', text: 'On a break', pause: true },
  { emoji: '🍽️', text: 'Having a meal', pause: true },
  { emoji: '🚶', text: 'Be right back', pause: true },
  { emoji: '📞', text: 'On a call', pause: false },
  { emoji: '🎧', text: 'Deep in it, hold on', pause: false },
  { emoji: '🙋', text: 'Need a hand', pause: false },
]
export const EMOJIS = ['💬', '📚', '🧘', '🏃', '🤒', '📦', '✍️', '🎯']

export const sinceLabel = (ms: number) => {
  const m = Math.floor(ms / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m`
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}
