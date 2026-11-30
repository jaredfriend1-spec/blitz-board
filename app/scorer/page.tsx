"use client"
import { useState, useEffect, useCallback, useRef } from 'react'
import { useAuth } from '@/components/AuthProvider'
import { db } from '@/lib/firebase'
import { ref, set, get, update, onValue } from 'firebase/database'
import { Home, CheckCircle2, Lock, Unlock, Eye, EyeOff, Archive, Copy, X, AlertTriangle } from 'lucide-react'
import { applyDraws, normalizeDraws, type DrawMap } from '@/lib/draws'
import Link from 'next/link'
import DayBar from '@/components/DayBar'
import { useTripView } from '@/components/useTripView'


// ── GOLF SCORING SYMBOL ────────────────────────────────────────────
function ScoreCell({ score, par, onChange, editable }: {
 score: number; par: number; onChange: (val: number) => void; editable: boolean
}) {
 const diff = score > 0 ? score - par : null
 let innerClass = ""
 let textClass = "text-sm font-black"

 if (diff === null) {
 innerClass = "w-11 h-11 rounded-lg bg-zinc-900 border border-zinc-800"
 textClass = "text-sm font-black text-zinc-700"
 } else if (diff <= -2) {
 innerClass = "w-11 h-11 rounded-full bg-black border-2 border-yellow-400 ring-2 ring-yellow-400 ring-offset-[3px] ring-offset-black"
 textClass = "text-sm font-black text-yellow-300"
 } else if (diff === -1) {
 innerClass = "w-11 h-11 rounded-full bg-black border-2 border-red-500"
 textClass = "text-sm font-black text-red-400"
 } else if (diff === 0) {
 innerClass = "w-11 h-11 rounded-lg bg-zinc-800 border border-zinc-700"
 textClass = "text-sm font-black text-white"
 } else if (diff === 1) {
 innerClass = "w-11 h-11 rounded-sm bg-black border-2 border-zinc-400"
 textClass = "text-sm font-black text-zinc-300"
 } else if (diff === 2) {
 innerClass = "w-11 h-11 rounded-sm bg-black border-2 border-zinc-400 ring-2 ring-zinc-600 ring-offset-[3px] ring-offset-black"
 textClass = "text-sm font-black text-zinc-400"
 } else {
 innerClass = "w-11 h-11 rounded-sm bg-zinc-800 border-2 border-zinc-600"
 textClass = "text-sm font-black text-zinc-500"
 }

 return (
 <div className="relative flex items-center justify-center">
 <div className={`${innerClass} flex items-center justify-center`}>
 {editable ? (
 <input
 type="number"
 value={score || ""}
 onChange={e => onChange(parseInt(e.target.value) || 0)}
 className="w-full h-full text-center bg-transparent outline-none font-black text-sm"
 style={{ color: 'inherit' }}
 min={1} max={12}
 />
 ) : (
 <span className={textClass}>{score || ''}</span>
 )}
 </div>
 </div>
 )
}

function ToPar({ raw, par }: { raw: number; par: number }) {
 if (!raw) return <span className="text-zinc-700">—</span>
 const diff = raw - par
 if (diff === 0) return <span className="text-white font-black">E</span>
 if (diff > 0) return <span className="text-rose-400 font-black">+{diff}</span>
 return <span className="text-emerald-400 font-black">{diff}</span>
}

function debounce<T extends (...args: any[]) => any>(fn: T, delay: number) {
 let timer: ReturnType<typeof setTimeout>
 return (...args: Parameters<T>) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), delay) }
}

export default function ScorerPage() {
 // Live data for the day open for scoring
 const [liveScores, setScores] = useState<Record<string, number[]>>({})
 const [liveCourse, setCourse] = useState<any>({ pars: Array(18).fill(4) })
 const [liveMoney, setMoney] = useState<any>({})
 const [liveMatchups, setMatchups] = useState<any>({})
 const [liveTeams, setTeams] = useState<any[]>([])
 const [livePlayers, setPlayers] = useState<any[]>([])
 const [livePairings, setPairings] = useState<any[]>([])
 const [liveDraws, setDraws] = useState<DrawMap>({})

 // ── WHICH DAY IS ON SCREEN ──
 // Tapping another day in the day bar shows that day's cards, finished
 // days included. Another day is always view-only: nothing on this page
 // can write to it, and the open day's scores are never touched.
 const trip = useTripView()
 const other = trip.other
 const viewOnly = !!other
 const scores: Record<string, number[]> = other ? other.scores : liveScores
 const course: any = other ? other.course : liveCourse
 const money: any = other ? other.money : liveMoney
 const matchups: any = other ? other.matchups : liveMatchups
 const teams: any[] = other ? Object.values(other.teams || {}) : liveTeams
 const players: any[] = other ? Object.values(other.roster || {}) : livePlayers
 const pairings: any[] = other ? Object.values(other.pairings || {}) : livePairings
 const draws: DrawMap = other ? normalizeDraws(other.draws) : liveDraws

 const allPars: number[] = course.pars || Array(18).fill(4)
 const nineHole: boolean = !!course.nineHole
 const nineHoleStart: 'front'|'back' = course.nineHoleStart || 'front'
 const holeOffset: number = nineHole && nineHoleStart === 'back' ? 9 : 0
 const pars: number[] = nineHole ? allPars.slice(holeOffset, holeOffset + 9) : allPars
 const [saveStatus, setSaveStatus] = useState<'idle'|'saving'|'saved'>('idle')

 const { role } = useAuth()
 const canEdit = role === 'scorer' || role === 'master'
 const [editModeOn, setEditMode] = useState(false)
 const editMode = editModeOn && !viewOnly
 const [isAdmin, setIsAdmin] = useState(false)
 const [activeMode, setActiveMode] = useState('')
 const [isMock, setIsMock] = useState(false)

 useEffect(() => {
 // Check session storage for edit mode and role
 if (sessionStorage.getItem('scorer-edit') === 'true') setEditMode(true)
 setIsAdmin(sessionStorage.getItem('role') === 'admin')
 onValue(ref(db,'tournament/meta'), snap => setIsMock(!!snap.val()?.isMock))
 // An empty day must clear the card — otherwise yesterday's scores linger on
 // screen after a new day is opened and get written into it on the next edit.
 onValue(ref(db,'tournament/scores'), snap => setScores(snap.val() || {}))
 onValue(ref(db,'tournament/course'), snap => {
 if (snap.val()) setCourse(snap.val())
 })
 onValue(ref(db,'tournament/teams'), snap => setTeams(snap.val() ? Object.values(snap.val()) : []))
 onValue(ref(db,'tournament/roster'), snap => setPlayers(snap.val() ? Object.values(snap.val()) : []))
 onValue(ref(db,'tournament/money'), snap => setMoney(snap.val() || {}))
 onValue(ref(db,'tournament/matchups'), snap => setMatchups(snap.val() || {}))
 onValue(ref(db,'tournament/pairings'), snap => setPairings(snap.val() ? Object.values(snap.val()) : []))
 }, [])

 // ── PAIRINGS ──
 // Teams hold for the whole tournament; pairings are who plays together
 // today. When the day has pairings the cards are laid out by group, since
 // that is how a card is kept on the course. Scores are stored per player
 // either way, so the view is only a layout choice.
 const [viewBy, setViewBy] = useState<'pairing'|'team'>('pairing')
 const teamOf = (pid: string) => teams.find((t:any) => (t.playerIds || []).includes(pid))
 const sortedPairings = [...pairings].sort((a:any, b:any) => (a.order ?? 0) - (b.order ?? 0))
 const byPairing = sortedPairings.length > 0 && viewBy === 'pairing'
 const pairedIds = new Set<string>(sortedPairings.flatMap((g:any) => g.playerIds || []))
 const teamPlayerIds: string[] = teams.flatMap((t:any) => t.playerIds || [])
 const unpaired = teamPlayerIds.filter(id => !pairedIds.has(id))
 const cards: any[] = byPairing
   ? [...sortedPairings, ...(unpaired.length ? [{ id:'__unpaired', name:'Not in a group', playerIds: unpaired }] : [])]
   : teams

 // ── DRAW SCORES ──
 // A player who misses a day can take another player's card. The drawn card
 // is written into scores like any other, so results and matches need no
 // special handling; tournament/draws records the source so skins can skip it.
 const [drawFor, setDrawFor] = useState<any>(null)
 const [drawSource, setDrawSource] = useState('')

 useEffect(() => {
   const unsub = onValue(ref(db, 'tournament/draws'), snap => setDraws(normalizeDraws(snap.val())))
   return () => unsub()
 }, [])

 // Keep every drawn card in step with its source as scores are entered.
 useEffect(() => {
   // Live data only — never the day being viewed.
   if (!Object.keys(liveDraws).length || !livePlayers.length) return
   const next = applyDraws(liveScores, liveDraws, liveCourse.nineHole ? 9 : 18)
   const changed = Object.keys(liveDraws).some(pid =>
     JSON.stringify(next[pid] || []) !== JSON.stringify(liveScores[pid] || []))
   if (changed) { setScores(next); saveScoresNow(next) }
 }, [liveScores, liveDraws, livePlayers])

 const saveScoresNow = async (sc: Record<string, number[]>) => {
   await set(ref(db, 'tournament/scores'), sc)
 }

 const confirmDraw = async () => {
   if (!drawFor || !drawSource) return
   await set(ref(db, `tournament/draws/${drawFor.id}`), {
     source: drawSource, setAt: Date.now(),
   })
   setDrawFor(null); setDrawSource('')
 }

 const clearDraw = async (pid: string) => {
   if (viewOnly) return
   await set(ref(db, `tournament/draws/${pid}`), null)
   const cleared = { ...scores, [pid]: Array(18).fill(0) }
   setScores(cleared); await saveScoresNow(cleared)
 }

 // Warn if the draw source is an opponent — they would halve every hole.
 const sourceIsOpponent = (targetName: string, sourceName: string) => {
   if (!targetName || !sourceName) return false
   return Object.values(matchups || {}).some((m: any) => {
     const side = [m.sideA, m.sideA2, m.sideB, m.sideB2].filter(Boolean)
     const a = [m.sideA, m.sideA2].filter(Boolean)
     const b = [m.sideB, m.sideB2].filter(Boolean)
     if (!side.includes(targetName) || !side.includes(sourceName)) return false
     return (a.includes(targetName) && b.includes(sourceName)) ||
            (b.includes(targetName) && a.includes(sourceName))
   })
 }

 // Save only the cards that were touched. Each group keeps its own players'
 // cards, so two people scoring different groups at once can never overwrite
 // each other the way writing the whole score sheet could.
 const dirtyIds = useRef<Set<string>>(new Set())
 const latestScores = useRef<Record<string, number[]>>({})
 const saveScores = useCallback(
 debounce(async () => {
 const ids = Array.from(dirtyIds.current)
 dirtyIds.current = new Set()
 if (!ids.length) return
 setSaveStatus('saving')
 const patch: Record<string, number[]> = {}
 ids.forEach(id => { patch[id] = latestScores.current[id] })
 await update(ref(db,'tournament/scores'), patch)
 setSaveStatus('saved')
 setTimeout(() => setSaveStatus('idle'), 2000)
 }, 800),
 []
 )

 const updateScore = (pid: string, holeIdx: number, val: number) => {
 if (!editMode || viewOnly) return
 if (liveDraws[pid]) return // drawn cards mirror their source
 const current = liveScores[pid] || Array(18).fill(0)
 const updated = [...current]
 updated[holeIdx] = val
 const newScores = { ...liveScores, [pid]: updated }
 setScores(newScores)
 latestScores.current = { ...latestScores.current, [pid]: updated }
 dirtyIds.current.add(pid)
 saveScores()
 }


 const clearDemo = async () => {
 await set(ref(db,'tournament'), null)
 }

 const lockScorer = () => {
 setEditMode(false)
 sessionStorage.removeItem('scorer-edit')
 }

 const totalHoles = pars.length
 const frontPars = pars.slice(0, Math.min(9, totalHoles))
 const backPars = pars.slice(9)
 const frontPar = nineHole ? pars.reduce((a:number,b:number)=>a+b,0) : pars.slice(0,9).reduce((a:number,b:number)=>a+b,0)
 const backPar = nineHole ? 0 : pars.slice(9,18).reduce((a:number,b:number)=>a+b,0)
 const totalPar = nineHole ? frontPar : frontPar + backPar

 // Show empty state only if no players at all — teams optional for 1v1/wheel
 if (players.length === 0) {
 return (
 <div className="min-h-screen bg-black text-white font-sans">
 <div className="max-w-7xl mx-auto flex justify-between items-center p-4 border-b border-zinc-900">
 <Link href="/"className="text-emerald-500 font-black flex items-center gap-2"><Home size={20}/> HUB</Link>
 <h1 className="text-xl font-black text-emerald-400">Live Scorer</h1>
 <div className="w-16"/>
 </div>
 <div className="text-center pt-32 max-w-lg mx-auto px-6">
 <p className="text-5xl mb-4">⛳</p>
 <h1 className="text-3xl font-black text-zinc-500 mb-4">No Match Active</h1>
 {isAdmin ? (
 <>
 <p className="text-zinc-600 mb-10 font-medium text-sm normal-case">Set up a Quick Match or Tournament to start scoring.</p>
 <Link href="/match" className="bg-emerald-500 text-black px-8 py-4 rounded-2xl font-bold hover:bg-emerald-400 transition-colors">
 Start a Quick Match →
 </Link>
 </>
 ) : (
 <p className="text-zinc-600 font-medium text-sm normal-case leading-relaxed">
 No match is active yet. Ask the admin to set one up.
 </p>
 )}
 </div>
 </div>
 )
 }

 return (
 <div className="min-h-screen bg-black text-white font-sans pb-8">

 {/* Demo banner */}
 {isMock && (
 <div className="bg-purple-500/10 border-b border-purple-500/30 px-4 py-2.5 flex items-center justify-between">
 <div className="flex items-center gap-2">
 <span className="text-purple-400 text-xs font-black">🎮 DEMO MODE</span>
 <span className="text-zinc-600 text-[10px] font-medium normal-case">Augusta National · Pro golfers</span>
 </div>
 <button onClick={clearDemo}
 className="bg-rose-500/20 border border-rose-500/30 text-rose-400 text-[10px] font-black px-3 py-1.5 rounded-lg hover:bg-rose-500/30 transition-colors">
 ✕ EXIT DEMO
 </button>
 </div>
 )}

 {/* Top bar */}
 <div className="sticky top-0 z-30 bg-black/95 backdrop-blur border-b border-zinc-900">
 <div className="max-w-7xl mx-auto flex justify-between items-center px-4 py-3">
 <Link href="/"className="text-emerald-500 font-black flex items-center gap-2 text-sm"><Home size={18}/> HUB</Link>
 <h1 className="text-lg font-black text-white tracking-tighter">LIVE SCORER</h1>
 <div className="flex items-center gap-3">
 {/* Save status */}
 <span className="text-xs font-black">
 {saveStatus==='saving' && <span className="text-zinc-500 animate-pulse">SAVING...</span>}
 {saveStatus==='saved' && <span className="text-emerald-400 flex items-center gap-1"><CheckCircle2 size={14}/> SAVED</span>}
 </span>
 {/* Edit mode indicator - minimal */}
 {editMode && (
 <span className="text-emerald-400 text-[10px] font-semibold flex items-center gap-1">
 <Unlock size={11}/> EDITING
 </span>
 )}
 </div>
 </div>
 </div>



 <DayBar meta={trip.meta} openDay={trip.openDay} viewDay={trip.viewDay} onView={trip.setView} status={trip.status} courseName={course?.name}/>

 {/* Legend */}
 <div className="max-w-7xl mx-auto px-4 py-3 flex items-center gap-4 overflow-x-auto border-b border-zinc-900/50">
 {[
 { label:'EAGLE', cls:'w-5 h-5 rounded-full border-2 border-yellow-400 ring-2 ring-yellow-400 ring-offset-[2px] ring-offset-black' },
 { label:'BIRDIE', cls:'w-5 h-5 rounded-full border-2 border-red-500' },
 { label:'PAR', cls:'w-5 h-5 rounded bg-zinc-800 border border-zinc-600' },
 { label:'BOGEY', cls:'w-5 h-5 rounded-sm border-2 border-zinc-400' },
 { label:'DBL', cls:'w-5 h-5 rounded-sm border-2 border-zinc-400 ring-2 ring-zinc-600 ring-offset-[2px] ring-offset-black' },
 ].map(item => (
 <div key={item.label} className="flex items-center gap-1.5 flex-shrink-0">
 <div className={item.cls}/>
 <span className="text-[9px] font-black text-zinc-600 tracking-wider">{item.label}</span>
 </div>
 ))}
 </div>

 <div className="max-w-7xl mx-auto px-2 sm:px-4 pt-6 space-y-10">

 {/* Lock/Unlock — TOP */}
 {!viewOnly && <div className="px-2">
 {editMode ? (
 <button onClick={lockScorer}
 className="w-full flex items-center justify-center gap-3 bg-emerald-500/10 hover:bg-emerald-500/20 border-2 border-emerald-500/40 hover:border-emerald-500 text-emerald-400 py-4 rounded-2xl font-bold text-sm transition-all">
 <Lock size={18}/> Lock Scorer
 </button>
 ) : (
 <button onClick={() => { if (canEdit) setEditMode(true) }}
 className="w-full flex items-center justify-center gap-3 bg-zinc-900/60 hover:bg-zinc-900 border border-zinc-700 hover:border-emerald-500 text-zinc-500 hover:text-emerald-400 py-4 rounded-2xl font-bold text-sm transition-all">
 <Unlock size={18}/> Unlock to Edit Scores
 </button>
 )}
 </div>}

 {/* Draw scores — visible summary so the feature is findable */}
 {(Object.keys(draws).length > 0 || editMode) && (
 <div className="px-2 mt-2">
 <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl px-4 py-3">
 <div className="flex items-center gap-2">
 <Copy size={13} className="text-amber-400"/>
 <p className="text-[11px] font-black text-zinc-400 tracking-widest">DRAW SCORES</p>
 </div>
 {Object.keys(draws).length > 0 ? (
 <div className="mt-2 space-y-1">
 {Object.entries(draws).map(([pid, d]) => (
 <div key={pid} className="flex items-center gap-2 text-[11px]">
 <span className="font-black text-amber-400">
 {players.find((x:any)=>x.id===pid)?.name || '?'}
 </span>
 <span className="text-zinc-600 font-medium normal-case">is using</span>
 <span className="font-black text-white">
 {players.find((x:any)=>x.id===d.source)?.name || '?'}
 </span>
 <span className="text-zinc-700 font-medium normal-case">&middot; not in skins</span>
 {editMode && (
 <button onClick={() => clearDraw(pid)}
 className="ml-auto text-zinc-600 hover:text-rose-400 transition-colors" aria-label="Clear draw">
 <X size={12}/>
 </button>
 )}
 </div>
 ))}
 </div>
 ) : (
 <p className="text-[10px] text-zinc-600 font-medium normal-case mt-1 leading-snug">
 Someone missing today? Tap <span className="text-zinc-400">USE DRAW</span> under their
 name below to copy another player&apos;s card.
 </p>
 )}
 </div>
 </div>
 )}

 {/* If no teams (1v1/wheel), show all players in one card */}
 {teams.length === 0 && players.length > 0 && (
 <div className="bg-zinc-950 rounded-[2rem] border-2 border-zinc-800 overflow-hidden shadow-2xl">
 <div className="bg-zinc-900 px-6 py-4 border-b-2 border-zinc-800 flex items-center justify-between">
 <h2 className="text-xl font-bold text-emerald-400 tracking-tight">Players</h2>
 <span className="text-[10px] text-zinc-600 font-semibold">{players.length} PLAYERS</span>
 </div>
 <div className="overflow-x-auto">
 <table className="border-collapse" style={{minWidth:'780px',width:'100%'}}>
 <thead>
 <tr className="bg-black">
 <th className="sticky left-0 bg-black z-20 border-r border-zinc-800 text-left px-4 py-2 text-[10px] text-zinc-600 font-black min-w-[130px]">PLAYER</th>
 {pars.slice(0,9).map((p:number,i:number) => (
 <th key={i} className="px-1 py-2 text-center w-12">
 <div className="text-[10px] text-zinc-500 font-black">{i+1}</div>
 <div className="text-[9px] text-zinc-700 font-black">p{p}</div>
 </th>
 ))}
 <th className="px-2 py-2 text-center w-14 bg-zinc-900/80">
 <div className="text-[10px] text-blue-400 font-black">OUT</div>
 <div className="text-[9px] text-zinc-600 font-black">{frontPar}</div>
 </th>
 {!nineHole && pars.slice(9,18).map((p:number,i:number) => (
 <th key={i+9} className="px-1 py-2 text-center w-12">
 <div className="text-[10px] text-zinc-500 font-black">{i+10}</div>
 <div className="text-[9px] text-zinc-700 font-black">p{pars[i+9]}</div>
 </th>
 ))}
 {!nineHole && (
 <th className="px-2 py-2 text-center w-14 bg-zinc-900/80">
 <div className="text-[10px] text-blue-400 font-black">IN</div>
 <div className="text-[9px] text-zinc-600 font-black">{backPar}</div>
 </th>
 )}
 <th className="px-3 py-2 text-center w-20 bg-emerald-950/60 border-l border-zinc-800">
 <div className="text-[10px] text-emerald-400 font-black">TOT</div>
 <div className="text-[9px] text-zinc-600 font-black">{totalPar}</div>
 </th>
 </tr>
 </thead>
 <tbody>
 {players.map((p:any) => {
 const sc = scores[p.id] || Array(18).fill(0)
 // For 9-hole, read/write scores at the correct offset
 const f9 = nineHole
 ? Array.from({length:9},(_,i)=>sc[holeOffset+i]||0).reduce((a:number,b:number)=>a+(Number(b)||0),0)
 : sc.slice(0,9).reduce((a:number,b:number)=>a+(Number(b)||0),0)
 const b9 = nineHole ? 0 : sc.slice(9,18).reduce((a:number,b:number)=>a+(Number(b)||0),0)
 const tot = f9+b9
 const topar = tot - totalPar
 return (
 <tr key={p.id} className="border-t border-zinc-900 hover:bg-zinc-900/20 transition-colors">
 <td className="sticky left-0 bg-black z-10 border-r border-zinc-800 px-4 py-3 min-w-[130px]">
 <div className="font-bold text-sm text-white">{p.name}</div>
 <div className="text-[9px] text-zinc-600 font-semibold">HCP {p.handicap||0}</div>
 {draws[p.id] ? (
 <button onClick={() => clearDraw(p.id)}
 className="mt-1 flex items-center gap-1 text-[9px] font-black text-amber-400 bg-amber-500/15 border border-amber-500/30 hover:border-amber-500 px-1.5 py-0.5 rounded-md transition-colors">
 <Copy size={9}/> DRAW · {(players.find((x:any)=>x.id===draws[p.id].source)?.name||'?').split(' ')[0]}
 <X size={9} className="ml-0.5"/>
 </button>
 ) : editMode ? (
 <button onClick={() => { setDrawFor(p); setDrawSource('') }}
 className="mt-1 flex items-center gap-1 text-[9px] font-black text-zinc-600 hover:text-amber-400 transition-colors">
 <Copy size={9}/> USE DRAW
 </button>
 ) : null}
 </td>
 {Array.from({length:9},(_,i)=>holeOffset+i).map(idx => (
 <td key={idx} className="px-1 py-2 text-center w-12">
 <ScoreCell score={sc[idx]} par={pars[idx-holeOffset]} editable={editMode} onChange={val=>updateScore(p.id,idx,val)}/>
 </td>
 ))}
 <td className="px-2 py-2 text-center w-14 bg-zinc-900/40">
 <span className={`text-sm font-bold ${f9>0?(f9-frontPar<0?'text-emerald-400':f9-frontPar>0?'text-rose-400':'text-white'):'text-zinc-700'}`}>
 {f9||'—'}
 </span>
 </td>
 {!nineHole && Array.from({length:9},(_,i)=>i+9).map(i => (
 <td key={i} className="px-1 py-2 text-center w-12">
 <ScoreCell score={sc[i]} par={pars[i]} editable={editMode} onChange={val=>updateScore(p.id,i,val)}/>
 </td>
 ))}
 {!nineHole && (
 <td className="px-2 py-2 text-center w-14 bg-zinc-900/40">
 <span className={`text-sm font-bold ${b9>0?(b9-backPar<0?'text-emerald-400':b9-backPar>0?'text-rose-400':'text-white'):'text-zinc-700'}`}>
 {b9||'—'}
 </span>
 </td>
 )}
 <td className="px-3 py-2 text-center w-20 bg-emerald-950/20 border-l border-zinc-800">
 <div className={`text-base font-bold ${tot>0?(topar<0?'text-emerald-400':topar>0?'text-rose-400':'text-white'):'text-zinc-700'}`}>{tot||'—'}</div>
 {tot>0&&<div className={`text-[9px] font-bold ${topar<0?'text-emerald-400':topar>0?'text-rose-400':'text-zinc-500'}`}>{topar===0?'E':topar>0?`+${topar}`:topar}</div>}
 </td>
 </tr>
 )
 })}
 </tbody>
 </table>
 </div>
 </div>
 )}

 {teams.length > 0 && sortedPairings.length > 0 && (
 <div className="px-2 flex bg-zinc-900 rounded-2xl p-1.5 border border-zinc-800 gap-1">
 {([['pairing','By Pairing'],['team','By Team']] as const).map(([k,lbl]) => (
 <button key={k} onClick={() => setViewBy(k)}
 className={`flex-1 py-2.5 rounded-xl font-black text-xs transition-all ${viewBy===k ? 'bg-emerald-500 text-black' : 'text-zinc-500 hover:text-zinc-300'}`}>
 {lbl}
 </button>
 ))}
 </div>
 )}

 {teams.length > 0 && cards.map(team => {
 const teamPlayers = (team.playerIds || []).map((pid: string) => players.find(p => p.id === pid)).filter(Boolean)
 return (
 <div key={team.id} className="bg-zinc-950 rounded-[2rem] border-2 border-zinc-800 overflow-hidden shadow-2xl">
 <div className="bg-zinc-900 px-6 py-4 border-b-2 border-zinc-800 flex items-center justify-between">
 <h2 className="text-xl font-black text-emerald-400 tracking-tight">{team.name}{byPairing && team.teeTime ? <span className="text-zinc-500 text-sm ml-3">{team.teeTime}</span> : null}</h2>
 <span className="text-[10px] text-zinc-600 font-black">{teamPlayers.length} PLAYERS</span>
 </div>
 <div className="overflow-x-auto">
 <table className="border-collapse"style={{minWidth:'780px',width:'100%'}}>
 <thead>
 <tr className="bg-black">
 <th className="sticky left-0 bg-black z-20 border-r border-zinc-800 text-left px-4 py-2 text-[10px] text-zinc-600 font-black min-w-[130px]">PLAYER</th>
 {pars.slice(0,9).map((p:number,i:number) => (
 <th key={i} className="px-1 py-2 text-center w-12">
 <div className="text-[10px] text-zinc-500 font-black">{i+1}</div>
 <div className="text-[9px] text-zinc-700 font-black">p{p}</div>
 </th>
 ))}
 <th className="px-2 py-2 text-center w-14 bg-zinc-900/80">
 <div className="text-[10px] text-blue-400 font-black">OUT</div>
 <div className="text-[9px] text-zinc-600 font-black">{frontPar}</div>
 </th>
 {!nineHole && pars.slice(9,18).map((p:number,i:number) => (
 <th key={i+9} className="px-1 py-2 text-center w-12">
 <div className="text-[10px] text-zinc-500 font-black">{i+10}</div>
 <div className="text-[9px] text-zinc-700 font-black">p{p}</div>
 </th>
 ))}
 {!nineHole && (
 <th className="px-2 py-2 text-center w-14 bg-zinc-900/80">
 <div className="text-[10px] text-blue-400 font-black">IN</div>
 <div className="text-[9px] text-zinc-600 font-black">{backPar}</div>
 </th>
 )}
 <th className="px-3 py-2 text-center w-20 bg-emerald-950/60 border-l border-zinc-800">
 <div className="text-[10px] text-emerald-500 font-black">TOT</div>
 <div className="text-[9px] text-zinc-600 font-black">{totalPar}</div>
 </th>
 </tr>
 </thead>
 <tbody>
 {teamPlayers.map((p:any) => {
 const pScores = scores[p.id] || Array(18).fill(0)
 const f9Raw = nineHole
 ? Array.from({length:9},(_,i)=>pScores[holeOffset+i]||0).reduce((a:number,b:number)=>a+(b||0),0)
 : pScores.slice(0,9).reduce((a:number,b:number)=>a+(b||0),0)
 const b9Raw = nineHole ? 0 : pScores.slice(9,18).reduce((a:number,b:number)=>a+(b||0),0)
 const totRaw = f9Raw + b9Raw
 const hasAny = pScores.some((s:number)=>s>0)
 return (
 <tr key={p.id} className="border-t border-zinc-900 hover:bg-zinc-900/30 transition-colors">
 <td className="sticky left-0 bg-zinc-950 z-20 border-r border-zinc-800 px-4 py-3">
 <div className="font-black text-sm text-white leading-tight">{p.name}</div>
 <div className="text-[9px] text-zinc-600 font-black mt-0.5">HCP {p.handicap||0}{byPairing && teamOf(p.id) ? <span className="text-blue-400/80"> · {teamOf(p.id).name}</span> : null}</div>
 {draws[p.id] ? (
 <button onClick={() => clearDraw(p.id)}
 className="mt-1 flex items-center gap-1 text-[9px] font-black text-amber-400 bg-amber-500/15 border border-amber-500/30 hover:border-amber-500 px-1.5 py-0.5 rounded-md transition-colors">
 <Copy size={9}/> DRAW · {(players.find((x:any)=>x.id===draws[p.id].source)?.name||'?').split(' ')[0]}
 <X size={9} className="ml-0.5"/>
 </button>
 ) : editMode ? (
 <button onClick={() => { setDrawFor(p); setDrawSource('') }}
 className="mt-1 flex items-center gap-1 text-[9px] font-black text-zinc-600 hover:text-amber-400 transition-colors">
 <Copy size={9}/> USE DRAW
 </button>
 ) : null}
 </td>
 {Array.from({length:9},(_,i)=>holeOffset+i).map(idx => (
 <td key={idx} className="px-0.5 py-2 text-center">
 <ScoreCell score={pScores[idx]} par={pars[idx-holeOffset]} editable={editMode} onChange={val=>updateScore(p.id,idx,val)}/>
 </td>
 ))}
 <td className="px-2 py-2 text-center bg-zinc-900/50 border-x border-zinc-800">
 <div className="font-black text-base text-white">{f9Raw||'—'}</div>
 {hasAny && <div className="text-[10px]"><ToPar raw={f9Raw} par={frontPar}/></div>}
 </td>
 {!nineHole && Array.from({length:9},(_,i)=>i+9).map(idx => (
 <td key={idx} className="px-0.5 py-2 text-center">
 <ScoreCell score={pScores[idx]} par={pars[idx]} editable={editMode} onChange={val=>updateScore(p.id,idx,val)}/>
 </td>
 ))}
 {!nineHole && (
 <td className="px-2 py-2 text-center bg-zinc-900/50 border-x border-zinc-800">
 <div className="font-black text-base text-white">{b9Raw||'—'}</div>
 {hasAny && <div className="text-[10px]"><ToPar raw={b9Raw} par={backPar}/></div>}
 </td>
 )}
 <td className="px-3 py-2 text-center bg-emerald-950/40 border-l border-zinc-800">
 <div className="font-black text-lg text-white">{totRaw||'—'}</div>
 {hasAny && <div className="text-sm font-black"><ToPar raw={totRaw} par={totalPar}/></div>}
 </td>
 </tr>
 )
 })}
 </tbody>
 </table>
 </div>
 </div>
 )
 })}
 </div>

 {/* ── BOTTOM ACTION BAR ── */}
 <div className="max-w-7xl mx-auto px-4 pt-6 pb-2 space-y-3">
 {editMode && (
 <button
 onClick={() => { setEditMode(false); sessionStorage.removeItem('scorer-edit') }}
 className="w-full flex items-center justify-center gap-3 bg-emerald-500/10 hover:bg-emerald-500/20 border-2 border-emerald-500/40 hover:border-emerald-500 text-emerald-400 py-4 rounded-2xl font-bold text-sm transition-all"
 >
 <Lock size={18}/> Lock Scorer
 </button>
 )}
 {!editMode && !viewOnly && (
 <button
 onClick={() => { if (canEdit) setEditMode(true) }}
 className="w-full flex items-center justify-center gap-3 bg-zinc-900/60 hover:bg-zinc-900 border border-zinc-700 hover:border-emerald-500 text-zinc-500 hover:text-emerald-400 py-4 rounded-2xl font-bold text-sm transition-all"
 >
 <Unlock size={18}/> Unlock to Edit Scores
 </button>
 )}
 {activeMode === 'match' && (
 <button
 onClick={async () => {
 const snap = await get(ref(db, 'tournament'))
 if (snap.exists()) {
 await set(ref(db, `history/${Date.now()}`), {
 ...snap.val(),
 _meta: { mode:'match', dayLabel:'Quick Match', archivedAt:Date.now(), courseName:snap.val().course?.name||'' }
 })
 }
 await set(ref(db, 'tournament'), null)
 window.location.href = '/history'
 }}
 className="w-full flex items-center justify-center gap-3 bg-zinc-900/60 hover:bg-zinc-900 border border-zinc-700 hover:border-amber-500 text-zinc-500 hover:text-amber-400 py-4 rounded-2xl font-bold text-sm transition-all"
 >
 <Archive size={18}/> Archive Match to History
 </button>
 )}
 </div>

 
 {drawFor && (
 <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
 onClick={() => setDrawFor(null)}>
 <div className="bg-zinc-950 border border-zinc-800 rounded-3xl w-full max-w-md p-6 space-y-4 max-h-[90vh] overflow-y-auto"
 onClick={e => e.stopPropagation()}>
 <div>
 <p className="font-black text-lg text-white">Draw score for {drawFor.name}</p>
 <p className="text-[11px] font-black text-zinc-500 mt-0.5">
 THEIR CARD MIRRORS THE PLAYER YOU PICK, HOLE BY HOLE
 </p>
 <p className="text-[10px] font-medium text-zinc-600 normal-case mt-2 leading-snug">
 The card is copied exactly as shot and {drawFor.name.split(' ')[0]}&apos;s own handicap
 is applied to it, so it scores like any other round. Drawing someone near your
 handicap keeps it fair.
 </p>
 </div>

 <div>
 <label className="text-[10px] font-black text-zinc-600 tracking-widest block mb-2">DRAW FROM</label>
 <div className="space-y-1.5">
 {players.filter((x:any) => x.id !== drawFor.id && !draws[x.id]).map((x:any) => {
 const opp = sourceIsOpponent(drawFor.name, x.name)
 return (
 <button key={x.id} onClick={() => setDrawSource(x.id)}
 className={`w-full flex items-center gap-2 px-3 py-2.5 rounded-xl border transition-all text-left ${
 drawSource===x.id ? 'bg-emerald-500/15 border-emerald-500' : 'bg-zinc-900 border-zinc-800 hover:border-zinc-600'}`}>
 <span className="font-black text-sm text-white flex-1 truncate">{x.name}</span>
 <span className="text-[10px] font-black text-zinc-600">HCP {x.handicap||0}</span>
 {opp && <AlertTriangle size={12} className="text-amber-400 flex-shrink-0"/>}
 </button>
 )
 })}
 </div>
 {drawSource && sourceIsOpponent(drawFor.name, players.find((x:any)=>x.id===drawSource)?.name || '') && (
 <p className="text-[10px] font-black text-amber-400 mt-2 leading-snug">
 ⚠ YOU HAVE A MATCH AGAINST THIS PLAYER. IDENTICAL CARDS HALVE EVERY HOLE AND THE BET PAYS NOTHING.
 </p>
 )}
 </div>

 <p className="text-[10px] font-medium text-zinc-600 normal-case leading-snug border-t border-zinc-900 pt-3">
 A drawn card does not play for skins — that score is already in the pot under
 the other player's name. It still counts for matches and team best ball.
 </p>

 <div className="flex gap-2">
 <button onClick={confirmDraw} disabled={!drawSource}
 className="flex-1 bg-emerald-500 hover:bg-emerald-400 disabled:bg-zinc-800 disabled:text-zinc-600 text-black py-3 rounded-2xl font-black text-sm transition-colors">
 USE THIS CARD
 </button>
 <button onClick={() => setDrawFor(null)}
 className="px-5 bg-zinc-800 hover:bg-zinc-700 text-zinc-400 py-3 rounded-2xl font-black text-xs transition-colors">
 CANCEL
 </button>
 </div>
 </div>
 </div>
 )}
</div>
 )
}