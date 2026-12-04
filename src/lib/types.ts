export type Profile = {
  id: string
  name: string
  color: string
  focus_music: string | null
  voice_link: string | null
  daily_goal_min?: number
  last_seen?: string | null
  /** Off time: a daily window they protect (no joining blocks), shown to the team */
  off_on?: boolean
  off_start?: string | null
  off_end?: string | null
  off_days?: number[] | null
  off_note?: string | null
  off_remind?: number[] | null
  off_tz?: string | null
  /** minutes before off time for planning tomorrow */
  off_buffer?: number | null
  created_at: string
}

export type Repeat = 'none' | 'daily' | 'weekdays'

export type Block = {
  id: string
  title: string
  notes: string | null
  starts_at: string
  focus_min: number
  break_min: number
  rounds: number
  repeat: Repeat
  color: string
  kind?: 'focus' | 'chat' | 'break'
  host: string
  created_at: string
}

export type Attendance = {
  id: string
  block_id: string
  occ_start: string
  user_id: string
  pledge: string | null
  proof: string | null
  result: 'done' | 'partly' | 'not' | null
  joined_at: string
  finished_at: string | null
}

export type Goal = {
  id: string
  title: string
  why: string | null
  target: number
  progress: number
  unit: string | null
  owner: string | null
  due: string | null
  color: string | null
  archived: boolean
  created_by: string | null
  created_at: string
  /** target: reach a number. habit: repeat on a cadence and keep a streak. milestone: one thing to finish. */
  kind?: 'target' | 'habit' | 'milestone'
  /** habit: a period is this many days long */
  every_days?: number
  /** habit: how many days in each period it must be done */
  per_period?: number
  /** habit: the first day of period one (yyyy-mm-dd) */
  start_day?: string | null
  /** habit: scheduled weekdays (0 = Sunday), instead of a period of every_days */
  weekdays?: number[] | null
  /** when a one-off goal was finished (null while open) */
  completed_at?: string | null
  /** who it belongs to: null or empty means everyone on the team */
  owners?: string[] | null
  awarded_at?: string | null
}

/** One day a habit was done. */
export type GoalCheck = { id: string; goal_id: string; user_id: string; day: string; xp: number; created_at: string }

export type TaskStatus = 'todo' | 'doing' | 'done'

export type Task = {
  id: string
  title: string
  owner: string | null
  status: TaskStatus
  /** yyyy-mm-dd, or null for "no date" */
  day: string | null
  due_time: string | null
  notes: string | null
  starred: boolean
  /** 1 = highest, null = no priority */
  priority: number | null
  parent_id: string | null
  position: number
  goal_id: string | null
  created_by: string | null
  done_at: string | null
  created_at: string
}

export type Idea = {
  id: string
  body: string
  created_by: string | null
  votes: string[]
  status: 'inbox' | 'later' | 'task' | 'dropped'
  created_at: string
  title?: string | null
  color?: string
  pinned?: boolean
  updated_at?: string | null
  updated_by?: string | null
}

export type Message = { id: string; user_id: string | null; body: string; created_at: string }

export type BoardMeta = {
  id: string
  name: string
  updated_by: string | null
  updated_at: string
  created_at: string
}

export type Activity = {
  id: string
  user_id: string | null
  kind: string
  body: string
  xp: number
  created_at: string
}

/** A single dated run of a block (repeating blocks have many). */
export type Occurrence = { block: Block; start: number; end: number; key: string }

export type View = 'office' | 'time' | 'calendar' | 'plan' | 'boards' | 'score'

export type WorkSession = {
  id: string
  user_id: string
  label: string
  source: 'manual' | 'block'
  block_key: string | null
  started_at: string
  ended_at: string | null
  last_seen: string
  created_at: string
}
