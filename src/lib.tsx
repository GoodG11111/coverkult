import { useEffect, useState } from 'react'
import { createClient, Session } from '@supabase/supabase-js'
const cfg = (() => { try { return JSON.parse(localStorage.getItem('ck_cfg') || '{}') } catch { return {} } })()
export const URL_ = (cfg.url || import.meta.env.VITE_SUPABASE_URL) as string
export const KEY = (cfg.key || import.meta.env.VITE_SUPABASE_ANON_KEY) as string
export const configured = !!URL_ && !!KEY
export const sb = createClient(URL_ || 'http://localhost', KEY || 'missing')
export const pub = (b: string, p?: string | null) => (p ? sb.storage.from(b).getPublicUrl(p).data.publicUrl : '')
export type Track = { id: string; title: string; genre: string; description: string | null; audio_path: string; cover_path: string | null; artist_id: string; play_count: number; profiles?: { username: string; display_name: string | null } }
export const SEL = '*, profiles(username,display_name)'
export function useSession() {
  const [s, setS] = useState<Session | null>(null)
  useEffect(() => {
    sb.auth.getSession().then(({ data }) => setS(data.session))
    const { data } = sb.auth.onAuthStateChange((_e, ses) => setS(ses))
    return () => data.subscription.unsubscribe()
  }, [])
  return s
}
export function useQ<T>(fn: () => PromiseLike<{ data: T | null; error: any }>, deps: any[]) {
  const [s, set] = useState<{ data: T | null; err: string; loading: boolean }>({ data: null, err: '', loading: true })
  useEffect(() => {
    let ok = true
    set(x => ({ ...x, loading: true }))
    fn().then(({ data, error }) => ok && set({ data, err: error?.message || '', loading: false }))
    return () => { ok = false }
  }, deps)
  return s
}
export const Cover = ({ t, size = 48 }: { t: Track; size?: number }) => {
  const u = pub('covers', t.cover_path)
  return u ? <img className="cover" style={{ width: size, height: size }} src={u} alt="" /> : <div className="cover ph" style={{ width: size, height: size }}>♪</div>
}
export const upload = (bucket: string, path: string, file: File, token: string, onp: (f: number) => void) =>
  new Promise<void>((res, rej) => {
    const x = new XMLHttpRequest()
    x.open('POST', `${URL_}/storage/v1/object/${bucket}/${path}`)
    x.setRequestHeader('Authorization', 'Bearer ' + token)
    x.setRequestHeader('apikey', KEY)
    x.setRequestHeader('Content-Type', file.type)
    x.upload.onprogress = e => e.lengthComputable && onp(e.loaded / e.total)
    x.onload = () => (x.status < 300 ? res() : rej(new Error(x.responseText)))
    x.onerror = () => rej(new Error('Network error during upload'))
    x.send(file)
  })
