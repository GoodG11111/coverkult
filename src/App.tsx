import { useState, FormEvent, ReactNode } from 'react'
import { Routes, Route, NavLink, Link, useParams } from 'react-router-dom'
import { sb, configured, pub, upload, Track, Cover, SEL, useSession, useQ } from './lib'
import { PlayerProvider, usePlayer } from './player'

const GENRES = ['Hip-Hop', 'Rap', 'Pop', 'R&B', 'Electronic', 'Beats', 'Rock', 'Lo-Fi', 'Other']

function TrackList({ tracks }: { tracks: Track[] }) {
  const { play, cur, playing, liked, like } = usePlayer()
  if (!tracks.length) return <p className="muted">Nothing here yet.</p>
  return <div className="list">{tracks.map((t, i) => (
    <div className="row-track" key={t.id}>
      <button className="play" onClick={() => play(tracks, i)}>{cur?.id === t.id && playing ? '⏸' : '▶'}</button>
      <Cover t={t} />
      <div className="grow"><b>{t.title}</b><small><Link to={`/u/${t.profiles?.username}`}>{t.profiles?.username}</Link> · {t.genre} · {t.play_count} plays</small></div>
      <button onClick={() => like(t.id)} aria-label="Like">{liked.has(t.id) ? '♥' : '♡'}</button>
    </div>))}</div>
}
function Section({ title, q }: { title: string; q: { data: Track[] | null; err: string; loading: boolean } }) {
  return <section><h2>{title}</h2>{q.err ? <p className="err">{q.err}</p> : q.loading ? <p className="muted">Loading…</p> : <TrackList tracks={q.data || []} />}</section>
}
function Home() {
  const s = useSession()
  const fresh = useQ<Track[]>(() => sb.from('tracks').select(SEL).eq('published', true).order('created_at', { ascending: false }).limit(20) as any, [])
  const pop = useQ<Track[]>(() => sb.from('tracks').select(SEL).eq('published', true).order('play_count', { ascending: false }).limit(10) as any, [])
  const fol = useQ<Track[]>(async () => {
    if (!s) return { data: [], error: null }
    const { data: f } = await sb.from('follows').select('followee_id').eq('follower_id', s.user.id)
    const ids = (f || []).map((x: any) => x.followee_id)
    if (!ids.length) return { data: [], error: null }
    return sb.from('tracks').select(SEL).in('artist_id', ids).eq('published', true).order('created_at', { ascending: false }).limit(20) as any
  }, [s?.user.id])
  return <><Section title="New releases" q={fresh} /><Section title="Popular" q={pop} />{s && <Section title="From artists you follow" q={fol} />}</>
}
function Discover() {
  const [q, setQ] = useState(''); const [g, setG] = useState('')
  const tr = useQ<Track[]>(() => {
    let b = sb.from('tracks').select(SEL).eq('published', true)
    if (g) b = b.eq('genre', g)
    if (q.trim()) b = b.ilike('title', `%${q.trim().replace(/[%,]/g, '')}%`)
    return b.order('play_count', { ascending: false }).limit(40) as any
  }, [q, g])
  const ar = useQ<any[]>(() => { let b = sb.from('profiles').select('id,username,display_name').order('created_at', { ascending: false }).limit(12)
    if (q.trim()) b = b.ilike('username', `%${q.trim().replace(/[%,]/g, '')}%`); return b as any }, [q])
  return <>
    <input className="search" placeholder="Search songs or artists" value={q} onChange={e => setQ(e.target.value)} />
    <div className="chips">{['', ...GENRES].map(x => <button key={x} className={g === x ? 'on' : ''} onClick={() => setG(x)}>{x || 'All'}</button>)}</div>
    <h2>Artists</h2><div className="chips">{(ar.data || []).map(a => <Link key={a.id} className="chip" to={`/u/${a.username}`}>@{a.username}</Link>)}</div>
    <Section title="Songs" q={tr} />
  </>
}
function Upload() {
  const s = useSession()!; const [msg, setMsg] = useState(''); const [pr, setPr] = useState(0); const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = new FormData(e.currentTarget)
    const audio = f.get('audio') as File, cover = f.get('cover') as File
    if (!audio.size || !audio.type.startsWith('audio/')) return setMsg('Choose a valid audio file (MP3, WAV, FLAC, OGG, M4A).')
    if (audio.size > 100 * 1024 * 1024) return setMsg('Audio file is larger than 100 MB.')
    if (cover.size && (!/^image\/(jpeg|png|webp)$/.test(cover.type) || cover.size > 5 * 1024 * 1024)) return setMsg('Cover must be JPG/PNG/WebP up to 5 MB.')
    setBusy(true); setMsg(''); setPr(0)
    try {
      const tok = (await sb.auth.getSession()).data.session!.access_token, uid = s.user.id
      const ext = (n: string) => n.split('.').pop()!.toLowerCase().replace(/[^a-z0-9]/g, '')
      const ap = `${uid}/${crypto.randomUUID()}.${ext(audio.name)}`
      await upload('audio', ap, audio, tok, setPr)
      let cp: string | null = null
      if (cover.size) { cp = `${uid}/${crypto.randomUUID()}.${ext(cover.name)}`; await upload('covers', cp, cover, tok, () => {}) }
      const { error } = await sb.from('tracks').insert({ artist_id: uid, title: String(f.get('title')).trim(), genre: f.get('genre'), description: f.get('description') || null, audio_path: ap, cover_path: cp })
      if (error) throw error
      setMsg('Published! Find it on your profile.'); e.currentTarget.reset()
    } catch (x: any) { setMsg('Upload failed: ' + (x.message || x)) }
    setBusy(false)
  }
  return <form className="form" onSubmit={submit}><h2>Upload</h2>
    <label>Audio file<input type="file" name="audio" accept="audio/*" required /></label>
    <label>Title<input name="title" required maxLength={120} /></label>
    <label>Cover image<input type="file" name="cover" accept="image/jpeg,image/png,image/webp" /></label>
    <label>Genre<select name="genre">{GENRES.map(g => <option key={g}>{g}</option>)}</select></label>
    <label>Description<textarea name="description" rows={3} /></label>
    {busy && <progress value={pr} max={1} />}{msg && <p className={msg.startsWith('Published') ? '' : 'err'}>{msg}</p>}
    <button className="primary" disabled={busy}>{busy ? 'Uploading…' : 'PUBLISH'}</button></form>
}
function Library() {
  const s = useSession()!; const [tab, setTab] = useState('liked'); const [name, setName] = useState(''); const [n, setN] = useState(0); const [open, setOpen] = useState('')
  const liked = useQ<Track[]>(async () => { const r = await sb.from('likes').select(`tracks(${SEL})`).eq('user_id', s.user.id).order('created_at', { ascending: false }); return { data: (r.data || []).map((x: any) => x.tracks).filter(Boolean), error: r.error } }, [tab])
  const hist = useQ<Track[]>(async () => { const r = await sb.from('listening_history').select(`tracks(${SEL})`).eq('user_id', s.user.id).order('played_at', { ascending: false }).limit(30); return { data: (r.data || []).map((x: any) => x.tracks).filter(Boolean), error: r.error } }, [tab])
  const pls = useQ<any[]>(() => sb.from('playlists').select('id,name').eq('owner_id', s.user.id).order('created_at') as any, [n])
  const inPl = useQ<Track[]>(async () => { if (!open) return { data: [], error: null }; const r = await sb.from('playlist_tracks').select(`tracks(${SEL})`).eq('playlist_id', open); return { data: (r.data || []).map((x: any) => x.tracks).filter(Boolean), error: r.error } }, [open])
  const create = async (e: FormEvent) => { e.preventDefault(); if (!name.trim()) return; const { error } = await sb.from('playlists').insert({ owner_id: s.user.id, name: name.trim(), is_public: true }); if (error) alert(error.message); setName(''); setN(n + 1) }
  return <><div className="chips">{['liked', 'history', 'playlists'].map(x => <button key={x} className={tab === x ? 'on' : ''} onClick={() => setTab(x)}>{x}</button>)}</div>
    {tab === 'liked' && <Section title="Liked songs" q={liked} />}
    {tab === 'history' && <Section title="Listening history" q={hist} />}
    {tab === 'playlists' && <><form className="inline" onSubmit={create}><input placeholder="New playlist name" value={name} onChange={e => setName(e.target.value)} /><button className="primary">Create</button></form>
      <div className="chips">{(pls.data || []).map(p => <button key={p.id} className={open === p.id ? 'on' : ''} onClick={() => setOpen(p.id)}>{p.name}</button>)}</div>
      {open && <Section title="Tracks" q={inPl} />}</>}</>
}
function ProfileView({ username }: { username?: string }) {
  const s = useSession(); const [n, setN] = useState(0); const [edit, setEdit] = useState(false)
  const p = useQ<any>(() => (username ? sb.from('profiles').select('*').eq('username', username) : sb.from('profiles').select('*').eq('id', s!.user.id)).maybeSingle() as any, [username, n, s?.user.id])
  const id = p.data?.id
  const tr = useQ<Track[]>(() => sb.from('tracks').select(SEL).eq('artist_id', id || '00000000-0000-0000-0000-000000000000').order('created_at', { ascending: false }) as any, [id, n])
  const st = useQ<any>(async () => { if (!id) return { data: null, error: null }
    const c = async (col: string) => (await sb.from('follows').select('*', { count: 'exact', head: true }).eq(col, id)).count || 0
    const me = s ? (await sb.from('follows').select('*').match({ follower_id: s.user.id, followee_id: id })).data?.length : 0
    return { data: { followers: await c('followee_id'), following: await c('follower_id'), me: !!me }, error: null } }, [id, n, s?.user.id])
  if (p.loading) return <p className="muted">Loading…</p>
  if (!p.data) return <p className="err">{p.err || 'Artist not found.'}</p>
  const own = s?.user.id === id
  const follow = async () => { if (!s) return alert('Log in to follow artists.'); const { error } = st.data?.me ? await sb.from('follows').delete().match({ follower_id: s.user.id, followee_id: id }) : await sb.from('follows').insert({ follower_id: s.user.id, followee_id: id }); if (error) alert(error.message); setN(n + 1) }
  const saveBio = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget); const { error } = await sb.from('profiles').update({ display_name: f.get('dn'), bio: f.get('bio') }).eq('id', id); if (error) alert(error.message); setEdit(false); setN(n + 1) }
  const del = async (t: Track) => { if (!confirm(`Delete "${t.title}"?`)) return; await sb.storage.from('audio').remove([t.audio_path]); if (t.cover_path) await sb.storage.from('covers').remove([t.cover_path]); const { error } = await sb.from('tracks').delete().eq('id', t.id); if (error) alert(error.message); setN(n + 1) }
  return <><div className="prof"><div className="avatar">{p.data.username[0].toUpperCase()}</div><div className="grow">
    <h2>{p.data.display_name || p.data.username}</h2><small>@{p.data.username} · {st.data?.followers ?? 0} followers · {st.data?.following ?? 0} following</small>
    <p>{p.data.bio || <span className="muted">No bio yet.</span>}</p></div>
    {own ? <><button onClick={() => setEdit(!edit)}>Edit</button><button onClick={() => sb.auth.signOut()}>Log out</button></> : <button className="primary" onClick={follow}>{st.data?.me ? 'Following' : 'Follow'}</button>}</div>
    {edit && <form className="form" onSubmit={saveBio}><input name="dn" defaultValue={p.data.display_name || ''} placeholder="Display name" /><textarea name="bio" rows={3} defaultValue={p.data.bio || ''} placeholder="Bio" /><button className="primary">Save</button></form>}
    <Section title="Uploads" q={tr} />
    {own && (tr.data || []).length > 0 && <div className="chips">{tr.data!.map(t => <button key={t.id} onClick={() => del(t)}>Delete “{t.title}”</button>)}</div>}</>
}
function Auth() {
  const [reg, setReg] = useState(false); const [msg, setMsg] = useState('')
  const go = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget); setMsg('')
    const email = String(f.get('email')), password = String(f.get('password'))
    if (reg) { const username = String(f.get('username')).toLowerCase(); if (!/^[a-z0-9_]{3,24}$/.test(username)) return setMsg('Username: 3-24 letters, numbers or _.')
      const { data, error } = await sb.auth.signUp({ email, password, options: { data: { username } } }); if (error) return setMsg(error.message)
      if (!data.session) setMsg('Account created. Check your email to confirm, then log in.')
    } else { const { error } = await sb.auth.signInWithPassword({ email, password }); if (error) setMsg(error.message) } }
  return <form className="form" onSubmit={go}><h2>{reg ? 'Create account' : 'Log in'}</h2>
    {reg && <input name="username" placeholder="username" required />}<input name="email" type="email" placeholder="email" required />
    <input name="password" type="password" placeholder="password (min 6)" minLength={6} required />{msg && <p className="err">{msg}</p>}
    <button className="primary">{reg ? 'Sign up' : 'Log in'}</button><button type="button" onClick={() => setReg(!reg)}>{reg ? 'I have an account' : 'Create an account'}</button></form>
}
const Gate = ({ children }: { children: ReactNode }) => (useSession() ? <>{children}</> : <Auth />)
function ProfileRoute() { const { username } = useParams(); return username ? <ProfileView username={username} key={username} /> : <Gate><ProfileView /></Gate> }

export default function App() {
  if (!configured) return <form className="form" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); localStorage.setItem('ck_cfg', JSON.stringify({ url: String(f.get('url')).trim(), key: String(f.get('key')).trim() })); location.reload() }}>
    <h2>COVERKULT setup</h2><p className="muted">Enter the Supabase project values once (Project Settings → API).</p>
    <input name="url" placeholder="Project URL" required /><input name="key" placeholder="anon public key" required /><button className="primary">Save</button></form>
  return <PlayerProvider><div className="shell">
    <nav><div className="logo">COVER<span>KULT</span></div>{['HOME:/', 'DISCOVER:/discover', 'UPLOAD:/upload', 'LIBRARY:/library', 'PROFILE:/profile'].map(x => { const [l, p] = x.split(':'); return <NavLink key={p} to={p} end={p === '/'}>{l}</NavLink> })}</nav>
    <main><Routes><Route path="/" element={<Home />} /><Route path="/discover" element={<Discover />} />
      <Route path="/upload" element={<Gate><Upload /></Gate>} /><Route path="/library" element={<Gate><Library /></Gate>} />
      <Route path="/profile" element={<ProfileRoute />} /><Route path="/u/:username" element={<ProfileRoute />} /></Routes></main></div></PlayerProvider>
}
