import { useMemo } from 'react'
import { useData } from './data'
import { occurrences, phaseAt } from './time'
import type { Occurrence } from './types'

export function useOccurrences(from: number, to: number): Occurrence[] {
  const { blocks } = useData()
  return useMemo(
    () => blocks.flatMap((b) => occurrences(b, from, to)).sort((a, b) => a.start - b.start),
    [blocks, from, to],
  )
}

/** The block running now and the next one today or tomorrow. */
export function useLiveAndNext(now: number) {
  const minute = Math.floor(now / 60_000)
  const all = useOccurrences(minute * 60_000 - 6 * 3600_000, minute * 60_000 + 36 * 3600_000)
  return useMemo(() => {
    // Breaks live on the calendar only. They are not rooms to join.
    const rooms = all.filter((o) => o.block.kind !== 'break')
    const live = rooms.filter((o) => o.start <= now && o.end > now)
    const next = rooms.find((o) => o.start > now) ?? null
    return { live, next }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, minute])
}

export const phaseLabel = (o: Occurrence, now: number) => {
  const p = phaseAt(o, now)
  return p.phase === 'focus' ? 'Focus' : p.phase === 'chat' ? 'Chatting' : p.phase === 'break' ? 'Break' : p.phase === 'lobby' ? 'Starting soon' : 'Done'
}
