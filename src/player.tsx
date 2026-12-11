import { createContext, useContext, useEffect, useRef, useState, ReactNode } from 'react'
import { sb, pub, Track, Cover, useSession } from './lib'
const Ctx = createContext<any>(null)
export const usePlayer = () => useContext(Ctx)
const fmt = (s: number) => (isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00')

export function PlayerProvider({ children }: { children: ReactNode }) {
  const a = useRef<HTMLAudioElement>(null)
  const s = useSession()
  const [queue, setQueue] = useState<Track[]>([]); const [i, setI] = useState(-1)
  const [playing, setPlaying] = useState(false); const [t, setT] = useState(0); const [d, setD] = useState(0)
  const [vol, setVol] = useState(1); const [full, setFull] = useState(false); const [err, setErr] = useState('')
  const [liked, setLiked] = useState<Set<string>>(new Set())
  const cur = queue[i]
  useEffect(() => {
    if (!s) return setLiked(new Set())
    sb.from('likes').select('track_id').eq('user_id', s.user.id).then(({ data }) => setLiked(new Set((data || []).map((r: any) => r.track_id))))
  }, [s?.user.id])
  useEffect(() => {
    if (!cur || !a.current) return
    setErr(''); a.current.src = pub('audio', cur.audio_path)
    a.current.play().catch(e => setErr('Playback failed: ' + e.message))
    sb.rpc('register_play', { p_track: cur.id }).then(() => {})
  }, [cur?.id])
  useEffect(() => { if (a.current) a.current.volume = vol }, [vol])
  const play = (list: Track[], idx: number) => { if (list[idx]?.id === cur?.id) return toggle(); setQueue(list); setI(idx) }
  const toggle = () => { const el = a.current; if (el && cur) el.paused ? el.play() : el.pause() }
  const next = () => (i < queue.length - 1 ? setI(i + 1) : a.current?.pause())
  const prev = () => { if (a.current && a.current.currentTime > 3) a.current.currentTime = 0; else if (i > 0) setI(i - 1) }
  const like = async (id: string) => {
    if (!s) return alert('Log in to like songs.')
    const has = liked.has(id)
    const { error } = has ? await sb.from('likes').delete().match({ user_id: s.user.id, track_id: id }) : await sb.from('likes').insert({ user_id: s.user.id, track_id: id })
    if (error) return alert(error.message)
    const n = new Set(liked); has ? n.delete(id) : n.add(id); setLiked(n)
  }
  return (
    <Ctx.Provider value={{ play, cur, playing, liked, like, setFull }}>
      {children}
      <audio ref={a} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onTimeUpdate={e => setT(e.currentTarget.currentTime)}
        onLoadedMetadata={e => setD(e.currentTarget.duration)} onEnded={next} onError={() => setErr('Could not load this audio file.')} />
      {cur && !full && (
        <div className="mini">
          <div className="mini-info" onClick={() => setFull(true)}><Cover t={cur} /><div><b>{cur.title}</b><small>{cur.profiles?.username}</small></div></div>
          <button onClick={prev} aria-label="Previous">⏮</button>
          <button onClick={toggle} aria-label="Play/Pause">{playing ? '⏸' : '▶'}</button>
          <button onClick={next} aria-label="Next">⏭</button>
          <div className="bar" style={{ width: `${d ? (t / d) * 100 : 0}%` }} />
        </div>
      )}
      {cur && full && (
        <div className="full">
          <button className="close" onClick={() => setFull(false)}>⌄</button>
          <Cover t={cur} size={300} />
          <h2>{cur.title}</h2><p>{cur.profiles?.display_name || cur.profiles?.username}</p>
          {err && <p className="err">{err}</p>}
          <input type="range" min={0} max={d || 0} step={0.1} value={t} onChange={e => { if (a.current) a.current.currentTime = +e.target.value }} />
          <div className="row"><small>{fmt(t)}</small><small>{fmt(d)}</small></div>
          <div className="row ctl">
            <button onClick={prev}>⏮</button><button className="big" onClick={toggle}>{playing ? '⏸' : '▶'}</button><button onClick={next}>⏭</button>
          </div>
          <div className="row ctl">
            <button onClick={() => like(cur.id)}>{liked.has(cur.id) ? '♥ Liked' : '♡ Like'}</button>
            <button onClick={() => navigator.clipboard.writeText(`${location.origin}/u/${cur.profiles?.username}`).then(() => alert('Artist link copied'))}>Share</button>
            <PlaylistAdd id={cur.id} />
          </div>
          <label className="vol">Volume <input type="range" min={0} max={1} step={0.01} value={vol} onChange={e => setVol(+e.target.value)} /></label>
        </div>
      )}
    </Ctx.Provider>
  )
}
function PlaylistAdd({ id }: { id: string }) {
  const s = useSession(); const [pl, setPl] = useState<any[]>([])
  useEffect(() => { if (s) sb.from('playlists').select('id,name').eq('owner_id', s.user.id).then(({ data }) => setPl(data || [])) }, [s?.user.id])
  if (!s) return null
  return (
    <select value="" onChange={async e => {
      if (!e.target.value) return
      const { error } = await sb.from('playlist_tracks').insert({ playlist_id: e.target.value, track_id: id })
      alert(error ? (error.code === '23505' ? 'Already in that playlist.' : error.message) : 'Added to playlist')
    }}>
      <option value="">{pl.length ? '+ Playlist' : 'No playlists yet'}</option>
      {pl.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  )
}
