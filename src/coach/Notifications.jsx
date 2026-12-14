import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Badge } from './ui'
import { supabase } from '../supabaseClient'

// The same coach-scoped requests as the mobile roster, including other teams.
async function pendingPictures() {
  const { data, error } = await supabase.from('tbl_profile_photo_requests')
    .select('id, user_id, athlete_id, athlete_name, storage_path, created_at')
    .eq('status', 'pending').order('created_at')
  if (error) throw error
  if (!data.length) return []
  const [photos, names] = await Promise.all([
    supabase.from('tbl_profile_photos').select('user_id, storage_path, updated_at')
      .in('user_id', [...new Set(data.map((r) => r.user_id))]),
    supabase.rpc('sa_athlete_names'),
  ])
  if (photos.error) throw photos.error
  const current = new Map(photos.data.map((p) => [p.user_id, p]))
  const byId = new Map((names.data || []).map((a) => [String(a.athlete_id), a]))
  const url = (path, version) => supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl
    + '?v=' + encodeURIComponent(version)
  return data.map((r) => {
    const photo = current.get(r.user_id)
    const athlete = byId.get(String(r.athlete_id))
    const name = [athlete?.first_name, athlete?.last_name].filter(Boolean).join(' ') || r.athlete_name || 'Athlete'
    return {
      key: 'picture:' + r.id, title: 'Profile picture request', athlete: { name },
      color: 'blue', icon: 'bi-person-bounding-box', text: 'Compare photos and approve or reject the change.',
      request: { id: r.id, userId: r.user_id, name, submitted: r.created_at,
        current: photo && url(photo.storage_path, photo.updated_at), proposed: url(r.storage_path, r.created_at) },
    }
  })
}

function PictureReview({ request, close, reviewed }) {
  const dialog = useRef(null)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => el.close()
  }, [])
  async function decide(approve) {
    setBusy(true)
    try {
      const result = await supabase.rpc('review_profile_photo_request', {
        p_request_id: request.id, p_approve: approve,
      })
      if (result.error) throw result.error
      reviewed(request.userId)
    } catch (err) {
      setError(err.message || 'Could not save your decision. Please try again.')
      setBusy(false)
    }
  }
  return (
    <dialog ref={dialog} className="sa-card sa-editor-dialog" style={{ maxWidth: 520 }}
      aria-label="Review profile picture" onCancel={(event) => { event.preventDefault(); if (!busy) close() }}>
      <h2 className="h5">Review profile picture</h2>
      <div className="fw-semibold">{request.name}</div>
      <div className="small text-muted mb-3">{new Date(request.submitted).toLocaleString()}</div>
      <div className="d-flex gap-3 text-center">
        {[['Current', request.current], ['Requested', request.proposed]].map(([label, src]) => (
          <figure key={label} className="w-50">
            {src ? <img className="rounded w-100" style={{ aspectRatio: '1', objectFit: 'contain' }}
              src={src} alt={label + ' photo'} onLoad={() => { if (label === 'Requested') setReady(true) }}
              onError={() => setError('Could not load the photo. Reopen this request to try again.')} />
              : <div>No current photo</div>}
            <figcaption className="small mt-1">{label}</figcaption>
          </figure>
        ))}
      </div>
      <p className="small">Approve only if the new photo clearly shows the same athlete. It will be used for face checks.</p>
      {error && <div role="alert" className="alert alert-danger">{error}</div>}
      <div className="d-flex gap-2">
        <button className="btn btn-outline-secondary me-auto" disabled={busy} onClick={close}>Cancel</button>
        <button className="btn btn-outline-danger" disabled={busy} onClick={() => decide(false)}>Reject</button>
        <button className="btn btn-sa" disabled={busy || !ready || !!error} onClick={() => decide(true)}>Approve</button>
      </div>
    </dialog>
  )
}

/** Alert keys the coach has already seen in the bell (this browser). */
const SEEN_KEY = 'smartathlete.notifications.seen'

function loadSeen() {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY))
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

function saveSeen(keys) {
  try { localStorage.setItem(SEEN_KEY, JSON.stringify(keys)) } catch { /* ignore */ }
}

/**
 * Top-bar bell: the team's alerts (high load, recovery needed, watch data waiting to sync).
 * The red count is alerts not seen yet; opening the bell marks them seen. An alert that
 * clears and later comes back counts as new again.
 *
 * `alerts` is null while the data is still loading.
 */
export function NotificationBell({ alerts: teamAlerts, onSelect, onReviewed }) {
  const [pictures, setPictures] = useState([])
  const [selected, setSelected] = useState(null)
  const [loadError, setLoadError] = useState(false)
  const latest = useRef(0)
  const refresh = useCallback(async () => {
    const version = ++latest.current
    try {
      const rows = await pendingPictures()
      if (version !== latest.current) return
      setPictures(rows)
      setLoadError(false)
    } catch {
      if (version === latest.current) setLoadError(true)
    }
  }, [])
  useEffect(() => {
    const update = () => { if (!document.hidden) refresh() }
    update()
    const timer = setInterval(update, 30000)
    document.addEventListener('visibilitychange', update)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [refresh])
  const alerts = useMemo(() => {
    if (!teamAlerts && !pictures.length) return null
    return [...pictures, ...(teamAlerts || [])]
  }, [pictures, teamAlerts])
  const reviewed = (userId) => {
    setSelected(null)
    setPictures((items) => items.filter((item) => item.request.userId !== userId))
    refresh()
    onReviewed({ silent: true })
  }
  const [seen, setSeen] = useState(loadSeen)
  const [open, setOpen] = useState(false)
  // Which ones were new when the bell was opened (marked with a dot while it's open)
  const [newAtOpen, setNewAtOpen] = useState(() => new Set())
  const wrapRef = useRef(null)
  const btnRef = useRef(null)

  // Forget alerts that have cleared, so they count as new if they return
  useEffect(() => {
    if (!alerts) return
    const live = new Set(alerts.map((a) => a.key))
    setSeen((prev) => {
      const kept = prev.filter((k) => live.has(k))
      if (kept.length === prev.length) return prev
      saveSeen(kept)
      return kept
    })
  }, [alerts])

  const unseen = alerts ? alerts.filter((a) => !seen.includes(a.key)) : []

  const close = (refocus) => {
    setOpen(false)
    if (refocus) btnRef.current?.focus()
  }

  const toggle = () => {
    if (open) return close(false)
    refresh()
    setNewAtOpen(new Set(unseen.map((a) => a.key)))
    setOpen(true)
    if (alerts && unseen.length) {
      const all = [...new Set([...seen, ...alerts.map((a) => a.key)])]
      setSeen(all)
      saveSeen(all)
    }
  }

  // Click outside or Escape closes it
  useEffect(() => {
    if (!open) return
    const onDown = (e) => { if (!wrapRef.current?.contains(e.target)) close(false) }
    const onKey = (e) => { if (e.key === 'Escape') close(true) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const go = (page) => {
    close(false)
    onSelect(page)
  }

  const count = unseen.length
  const label = count ? `Notifications, ${count} new` : 'Notifications'

  return (
    <div className="position-relative" ref={wrapRef}>
      {selected && <PictureReview request={selected} close={() => setSelected(null)} reviewed={reviewed} />}
      <button
        ref={btnRef}
        className="sa-icon-btn"
        onClick={toggle}
        aria-label={label}
        title={label}
        aria-haspopup="true"
        aria-expanded={open}
        id="notifications-btn"
      >
        <i className={`bi ${count ? 'bi-bell-fill' : 'bi-bell'}`} />
        {count > 0 && <span className="sa-count" aria-hidden="true">{count > 9 ? '9+' : count}</span>}
      </button>

      {open && (
        <div className="sa-notif" role="dialog" aria-label="Notifications">
          <div className="sa-notif-head">
            <div>
              <div className="t">Notifications</div>
              <div className="s">
                {!alerts ? 'Loading…' : alerts.length ? `${alerts.length} active alert${alerts.length === 1 ? '' : 's'}` : loadError ? 'Some alerts are unavailable' : 'Nothing needs attention'}
              </div>
            </div>
          </div>

          {loadError && <div className="p-3 small" role="alert">Could not load photo requests. <button className="btn btn-link btn-sm" onClick={refresh}>Retry</button></div>}
          {!loadError && alerts && alerts.length === 0 && (
            <div className="sa-notif-empty">
              <i className="bi bi-check2-circle" />
              You're all caught up.
            </div>
          )}

          {alerts && alerts.length > 0 && (
            <div className="sa-notif-list">
              {alerts.map((al) => (
                <button key={al.key} className="sa-notif-item" onClick={() => {
                  if (!al.request) return go(al.page)
                  close(false)
                  setSelected(al.request)
                }}>
                  <Badge color={al.color}><i className={`bi ${al.icon}`} /></Badge>
                  <div className="flex-grow-1" style={{ minWidth: 0 }}>
                    <div className="t">{al.title}{al.athlete ? ` — ${al.athlete.name}` : ''}</div>
                    <div className="s">{al.text}</div>
                  </div>
                  {newAtOpen.has(al.key) && <span className="sa-notif-new" aria-label="New" />}
                </button>
              ))}
            </div>
          )}

          <div className="sa-notif-foot">
            <button onClick={() => go('dashboard')}>Open Dashboard</button>
          </div>
        </div>
      )}
    </div>
  )
}
