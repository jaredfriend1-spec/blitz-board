"use client"
import { useState } from 'react'
import { db } from '@/lib/firebase'
import { ref, get, update } from 'firebase/database'
import { Check } from 'lucide-react'
import { useAuth } from '@/components/AuthProvider'
import { DAY_LABELS, openDayUpdates } from '@/lib/plan'

// ─────────────────────────────────────────────────────────────────────
// DAY BAR
// Sits at the top of the scorer and payouts. Shows the trip and a button
// for every day. Tapping a day shows that day on this page — finished
// days included — without changing which day is open for scoring, so
// anyone can look back at Day 1 while Day 2 is being played.
// Whoever runs the tournament also gets a button to open a viewed day for
// scoring.
// ─────────────────────────────────────────────────────────────────────

type Props = {
  meta: any
  openDay: string | null
  viewDay: string | null
  onView: (day: string) => void
  status: (day: string | null) => string
  courseName?: string
  inset?: boolean
}

export default function DayBar({ meta, openDay, viewDay, onView, status, courseName, inset = false }: Props) {
  const { role } = useAuth()
  const canSwitch = role === 'scorer' || role === 'master'
  const [busy, setBusy] = useState(false)

  if (!meta || meta.isMock || meta.mode !== 'tournament' || !meta.tripName) return null

  const total: number = meta.totalDays || 1
  const days = DAY_LABELS.slice(0, total)
  const finished = meta.status === 'complete'
  const viewing = viewDay !== openDay
  const st = status(viewDay)

  const openForScoring = async () => {
    if (!viewDay) return
    if (!confirm(`Open ${viewDay} for scoring?\n\n${openDay ? `${openDay} is saved exactly as it is and you can switch back.\n\n` : ''}Everyone's scorer, results and payouts will move to ${viewDay}.`)) return
    setBusy(true)
    try {
      const snap = await get(ref(db, 'tournament'))
      const u = openDayUpdates(snap.val() || {}, viewDay)
      if (Object.keys(u).length) await update(ref(db, 'tournament'), u)
    } catch (e: any) {
      alert(`${viewDay} was not opened. ${/permission/i.test(String(e?.message)) ? 'Sign out, sign back in, and try again.' : String(e?.message || e)}`)
    } finally { setBusy(false) }
  }

  return (
    <div className={inset ? 'max-w-4xl mx-auto mb-6 rounded-xl border border-zinc-800 bg-zinc-950' : 'border-b border-zinc-800 bg-zinc-950'}>
      <div className="max-w-7xl mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="min-w-0">
          <div className="text-xs text-zinc-500 truncate">{meta.tripName}</div>
          <div className="font-semibold text-white leading-tight">
            {viewDay ? `${viewDay} of ${total}` : finished ? 'Tournament finished' : 'No day open'}
            {courseName && <span className="text-zinc-400 font-normal"> at {courseName}</span>}
          </div>
          {viewDay && (
            <div className={`text-xs mt-0.5 ${st === 'open' ? 'text-emerald-400' : 'text-amber-400'}`}>
              {st === 'open' ? 'Open for scoring'
                : st === 'finished' ? 'Finished. Viewing only, scores cannot be changed here.'
                : st === 'saved' ? 'Not open for scoring. Viewing only.'
                : 'Not started yet.'}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {total > 1 && days.map((day, i) => {
            const sel = day === viewDay
            const done = status(day) === 'finished'
            const isOpen = day === openDay
            return (
              <button key={day} onClick={() => onView(day)}
                title={isOpen ? `${day}, open for scoring` : done ? `${day}, finished` : day}
                className={`h-9 min-w-[2.75rem] px-2.5 rounded-lg border text-sm font-semibold flex items-center justify-center gap-1 ${sel ? 'bg-emerald-500 border-emerald-500 text-black' : isOpen ? 'border-emerald-500/60 text-emerald-400 hover:bg-emerald-500/10' : 'border-zinc-700 text-zinc-300 hover:border-zinc-500'}`}>
                {done && <Check size={12}/>}
                <span className="hidden sm:inline">Day </span>{i + 1}
                {isOpen && !sel && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"/>}
              </button>
            )
          })}
          {viewing && openDay && (
            <button onClick={() => onView(openDay)} className="h-9 px-3 rounded-lg text-sm font-semibold text-emerald-400 hover:text-emerald-300 underline underline-offset-4">
              Back to {openDay}
            </button>
          )}
          {viewing && canSwitch && (st === 'saved' || st === 'planned') && (
            <button onClick={openForScoring} disabled={busy} className="h-9 px-3 rounded-lg border border-zinc-700 hover:border-emerald-500 text-sm text-zinc-300">
              {busy ? 'Opening…' : `Open ${viewDay} for scoring`}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
