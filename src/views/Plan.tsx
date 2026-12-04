import { useState } from 'react'
import { Lightbulb, ListChecks, Target } from 'lucide-react'
import { useData } from '../lib/data'
import Tasks from './Tasks'
import Goals from './Goals'
import Ideas from './Ideas'

export type PlanTab = 'tasks' | 'goals' | 'ideas'
const KEY = 'hq-plan-tab'

export const readPlanTab = (): PlanTab => {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'goals' || v === 'ideas' ? v : 'tasks'
  } catch {
    return 'tasks'
  }
}

export default function Plan() {
  const { tasks, goals, ideas } = useData()
  const [tab, setTab] = useState<PlanTab>(readPlanTab)
  const pick = (t: PlanTab) => {
    setTab(t)
    try {
      localStorage.setItem(KEY, t)
    } catch {
      /* ignore */
    }
  }
  const open = tasks.filter((t) => t.status !== 'done').length
  const tabs: { id: PlanTab; label: string; icon: typeof Target; n: number }[] = [
    { id: 'tasks', label: 'Tasks', icon: ListChecks, n: open },
    { id: 'goals', label: 'Goals', icon: Target, n: goals.filter((g) => !g.archived).length },
    { id: 'ideas', label: 'Idea inbox', icon: Lightbulb, n: ideas.filter((i) => i.status === 'inbox').length },
  ]
  return (
    <div className="plan">
      <div className="plan-tabs" role="tablist">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={`plan-tab ${tab === t.id ? 'on' : ''}`} onClick={() => pick(t.id)}>
            <t.icon size={18} /> {t.label} <span className="count">{t.n}</span>
          </button>
        ))}
      </div>
      {tab === 'tasks' && <Tasks />}
      {tab === 'goals' && <Goals />}
      {tab === 'ideas' && <Ideas />}
    </div>
  )
}
