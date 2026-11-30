"use client"
import { useState, useEffect } from 'react'
import { db } from '@/lib/firebase'
import { ref, onValue } from 'firebase/database'
import { dayData, tripDayRecords, type TripDay } from '@/lib/plan'

// ─────────────────────────────────────────────────────────────────────
// WHICH DAY IS ON SCREEN
// Lets the scorer and payouts show any day of the trip — including days
// already finished and saved to History — without touching which day is
// open for scoring. `other` is the day being looked at when it is not the
// open day; pages use it instead of their live data, read-only.
// ─────────────────────────────────────────────────────────────────────

export function useTripView() {
  const [t, setT] = useState<any>(null)
  const [history, setHistory] = useState<any>(null)
  const [view, setView] = useState<string>('')

  useEffect(() => onValue(ref(db, 'tournament'), snap => setT(snap.val() || {})), [])
  const meta = t?.meta || {}
  const isTrip = meta.mode === 'tournament' && !meta.isMock && !!meta.tripName
  useEffect(() => {
    if (!isTrip) return
    return onValue(ref(db, 'history'), snap => setHistory(snap.val()))
  }, [isTrip])

  const openDay: string | null = meta.status === 'complete' ? null : (meta.currentDay || null)
  const days: TripDay[] = isTrip ? tripDayRecords(t, history) : []
  // With no day open (tournament finished) show the last day played.
  const viewDay: string | null = isTrip ? (view || openDay || days[days.length - 1]?.label || null) : null

  let other: TripDay | null = null
  if (isTrip && viewDay && viewDay !== openDay) {
    other = days.find(d => d.label === viewDay) || null
    if (!other) {
      // A day with no scores yet: show its planned course and groups.
      const d = dayData(t, viewDay)
      other = {
        label: viewDay, source: 'plan',
        roster: t?.roster || {}, teams: t?.teams || {}, money: t?.money || {}, format: t?.format || null,
        course: d.course || t?.course || { pars: [] }, scores: {}, draws: {}, matchups: d.matchups || {}, pairings: d.pairings || {},
      }
    }
  }

  const closedDays: string[] = meta.closedDays || []
  const status = (day: string | null) =>
    !day ? '' : closedDays.includes(day) || days.find(d => d.label === day)?.source === 'history' ? 'finished'
      : day === openDay ? 'open' : days.some(d => d.label === day) ? 'saved' : 'planned'

  return { meta, isTrip, openDay, viewDay, setView, other, status }
}
