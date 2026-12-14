import PhotoCrop from './PhotoCrop'
import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'
import { PageHeader } from './ui'
import { createTeam, newTeamCode, renameTeam } from './coachTeams'

const bannerCache = new Map()

export function TeamBanner({ team, version = 0 }) {
  const [banner, setBanner] = useState(() => bannerCache.get(team.id))
  const id = team.id
  useEffect(() => {
    let active = true
    async function load() {
      const cached = bannerCache.get(id)
      if (cached && cached.until > Date.now()) { if (active) setBanner(cached); return }
      const { data } = await supabase.storage.from('team-banners').createSignedUrl(id + '/banner', 3600)
      if (active) {
        const entry = { id, url: data?.signedUrl ? data.signedUrl + '&v=' + version : null, until: Date.now() + (data ? 2400000 : 30000) }
        bannerCache.set(id, entry); setBanner(entry)
      }
    }
    load()
    const timer = setInterval(load, 45 * 60 * 1000)
    return () => { active = false; clearInterval(timer) }
  }, [id, version])
  return <div aria-hidden="true" className="mb-2">
    <div className="rounded bg-body-secondary overflow-hidden" style={{ aspectRatio: '3 / 1' }}>
      {banner?.id === id && banner.url && <img className="w-100 h-100 object-fit-cover" src={banner.url} alt="" />}
    </div>
  </div>
}

export function Teams({ t, onOpen, picker = false, onSettings }) {
  const [name, setName] = useState('')
  const [renaming, setRenaming] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [crop, setCrop] = useState(null)
  const [version, setVersion] = useState(0)
  async function run(fn) {
    setBusy(true); setError(''); setNotice('')
    try { await fn() } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  function upload(team, file) {
    if (!file) return
    run(async () => {
      if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024)
        throw new Error('Choose a JPG, PNG, or WebP photo up to 5 MB.')
      const { error } = await supabase.storage.from('team-banners').upload(team.id + '/banner', file, { upsert: true, cacheControl: '0', contentType: file.type })
      if (error) throw error
      bannerCache.delete(team.id)
      setVersion(Date.now()); setNotice('Photo updated for ' + team.name + '.')
    })
  }
  return <>
    {crop && <PhotoCrop banner file={crop.file} onCancel={() => setCrop(null)} onApply={file => upload(crop.team, file)} />}
    <PageHeader crumb={picker ? 'Athletes' : 'Teams'} title={picker ? 'Choose a team' : 'Teams & codes'}>
      {picker && <button className="btn btn-outline-success" onClick={onSettings}>Team settings</button>}
    </PageHeader>
    {!picker && <form className="sa-card p-3 mb-3 w-100" onSubmit={e => {
      e.preventDefault(); run(async () => { const team = await createTeam(name); await t.reload(); t.setActiveTeamId(team.id); setName(''); setNotice(team.name + ' created.') })
    }}>
      <label className="form-label" htmlFor="new-team-name">New team name</label>
      <div className="d-flex gap-2">
        <input id="new-team-name" className="form-control flex-grow-1" style={{ minWidth: 0 }} value={name} maxLength={60} onChange={e => setName(e.target.value)} />
        <button className="btn btn-success flex-shrink-0" disabled={busy || !name.trim()}>Create</button>
      </div>
    </form>}
    {(t.error || error) && <div className="alert alert-danger" role="alert">{error || t.error}</div>}
    {notice && <div className="alert alert-success" role="status">{notice}</div>}
    {!t.teams && <p>Loading teams...</p>}
    {t.teams?.length === 0 && <p>Create your first team to start adding athletes.</p>}
    <div className="row g-3 justify-content-center mb-4">
      {(t.teams || []).map(team => {
        const heading = <><TeamBanner team={team} version={version} /><strong>{team.name}</strong>
          <div className="small text-muted">{team.athleteCount} {team.athleteCount === 1 ? 'athlete' : 'athletes'}</div></>
        return <div className="col-12 col-sm-6 col-xl-4" key={team.id}>
          {picker ? <button className="sa-card p-3 w-100 text-start text-body" onClick={() => onOpen(team.id)}>
            {heading}<span className="text-success">View athletes &rarr;</span>
          </button> : <fieldset disabled={busy} className="sa-card p-3 h-100">
            {heading}
            <label className="form-label small mt-2 d-block">
              Team banner photo
              <input type="file" className="form-control form-control-sm" accept="image/jpeg,image/png,image/webp"
                onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) setCrop({team, file}) }} />
            </label>
            <p>Team code <strong>{team.joinCode}</strong></p>
            <div className="d-flex flex-wrap gap-2">
              <button className="btn btn-sm btn-outline-secondary" onClick={() => run(async () => { await navigator.clipboard.writeText(team.joinCode); setNotice('Code copied.') })}>Copy code</button>
              <button className="btn btn-sm btn-outline-secondary" onClick={() => {
                if (window.confirm('Replace the current join code for ' + team.name + '?')) run(async () => { await newTeamCode(team.id); await t.reload() })
              }}>New code</button>
              <button className="btn btn-sm btn-outline-secondary" onClick={() => setRenaming({ id: team.id, value: team.name })}>Rename</button>
              <button className="btn btn-sm btn-link" onClick={() => onOpen(team.id)}>View athletes</button>
            </div>
            {renaming?.id === team.id && <form className="d-flex gap-2 mt-2" onSubmit={e => {
              e.preventDefault(); run(async () => { await renameTeam(team.id, renaming.value); setRenaming(null); await t.reload() })
            }}>
              <input aria-label="Team name" className="form-control" autoFocus maxLength={60} value={renaming.value} onChange={e => setRenaming({ id: team.id, value: e.target.value })} onKeyDown={e => { if (e.key === 'Escape') setRenaming(null) }} />
              <button className="btn btn-success" disabled={!renaming.value.trim()}>Save</button>
            </form>}
          </fieldset>}
        </div>
      })}
    </div>
  </>
}
