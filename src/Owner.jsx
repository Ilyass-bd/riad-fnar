import { useCallback, useEffect, useState } from 'react'
import config from '../site.config.json'
import { addDays, taken, today, whatsappUrl } from '../shared/rules.js'
import { guestCount, locales, money, nightCount, shortDate, strings } from './i18n.js'

const savedKey = () => { try { return sessionStorage.getItem('riad-key') ?? '' } catch { return '' } }

export default function Owner({ t, lang, tools }) {
  const [key, setKey] = useState(savedKey)
  const [typed, setTyped] = useState('')
  const [list, setList] = useState(null)
  const [notes, setNotes] = useState([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('') // which part of the page asked for nights already taken
  const [told, setTold] = useState(null) // the stay just confirmed, to tell the guest
  const [week, setWeek] = useState(0)
  const [copied, setCopied] = useState('')
  const [closing, setClosing] = useState({ room: config.rooms[0].id, from: '', to: '', message: '' })
  const now = today(config)
  const roomName = (id) => config.rooms.find((r) => r.id === id)?.name[lang] ?? id

  const api = useCallback((path, options) => fetch(`/api/owner/${path}`, { ...options, headers: { Authorization: `Bearer ${encodeURIComponent(key)}` } }), [key])
  const load = useCallback(async () => {
    if (!key) return
    try {
      const [reply, noteReply] = await Promise.all([api('stays'), api('notes')])
      if (reply.status === 401) { try { sessionStorage.removeItem('riad-key') } catch { /* ignore */ } setKey(''); setError(t.wrong); return }
      if (reply.status === 429) { try { sessionStorage.removeItem('riad-key') } catch { /* ignore */ } setKey(''); setError(t.lockedOut); return }
      if (!reply.ok || !noteReply.ok) throw new Error()
      setNotes(await noteReply.json())
      setList(await reply.json())
      setError('')
      try { sessionStorage.setItem('riad-key', key) } catch { /* ignore */ }
    } catch { setError(t.loadError) }
  }, [api, key, t])
  useEffect(() => { load(); const timer = setInterval(load, 20000); return () => clearInterval(timer) }, [load])

  async function change(path, options) {
    setNotice('')
    try {
      const reply = await api(path, options)
      if (reply.status === 409) setNotice(path === 'blocks' ? 'block' : 'requests')
      else if (!reply.ok) throw new Error()
      await load()
      return reply.ok
    } catch { setError(t.loadError) }
  }
  async function answer(s, status) {
    if (await change(`stays/${s.id}`, { method: 'PATCH', body: JSON.stringify({ status }) })) setTold(status === 'confirmed' ? s : null)
  }
  async function closeNights(e) {
    e.preventDefault()
    if (await change('blocks', { method: 'POST', body: JSON.stringify(closing) })) setClosing({ ...closing, from: '', to: '', message: '' })
  }
  async function copy(id) {
    try { await navigator.clipboard.writeText(`${location.origin}/api/calendar/${id}.ics`); setCopied(id) } catch { /* the address stays visible */ }
  }

  if (!key) return (
    <main className="signin">
      {tools}
      <h1>{t.owner}</h1>
      <form onSubmit={(e) => { e.preventDefault(); setError(''); setKey(typed) }}>
        <label>{t.password}<input type="password" autoComplete="current-password" value={typed} onChange={(e) => setTyped(e.target.value)} required /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button">{t.signIn}</button>
      </form>
      <p><a href="#">{t.site}</a></p>
    </main>
  )

  const all = list ?? []
  const waiting = all.filter((s) => s.status === 'new' && s.to > now)
  const confirmed = all.filter((s) => s.status === 'confirmed')
  const upcoming = confirmed.filter((s) => s.to > now)
  const guestsOf = (rows) => rows.filter((s) => !s.blocked)
  const today3 = [
    [t.arriving, guestsOf(confirmed.filter((s) => s.from === now))],
    [t.leaving, guestsOf(confirmed.filter((s) => s.to === now))],
  ]
  const tonight = config.rooms.filter((r) => taken(upcoming, r.id, now, addDays(now, 1))).length
  const dates = Array.from({ length: 14 }, (_, i) => addDays(now, week * 7 + i))
  const on = (rows, room, date) => rows.find((s) => s.room === room && s.from <= date && date < s.to)
  // Arabic day names are whole words, too wide for the columns on a phone.
  const letter = new Intl.DateTimeFormat(locales[lang], { weekday: lang === 'ar' ? 'narrow' : 'short', timeZone: 'UTC' })
  const span = (s) => <>{shortDate(s.from, lang)} <span aria-hidden="true">{lang === 'ar' ? '←' : '→'}</span> {shortDate(s.to, lang)}</>
  // Written in the language the guest used on the site.
  const yes = (s) => {
    const l = strings[s.lang] ? s.lang : 'fr'
    const parts = { n: s.name, r: config.rooms.find((r) => r.id === s.room)?.name[l] ?? s.room, s: config.name, a: shortDate(s.from, l), b: shortDate(s.to, l), t: money(s.total, l) }
    return strings[l].yes.replace(/\{(\w)\}/g, (_, key) => parts[key])
  }

  return (
    <main className="owner">
      <div className="ownerhead">
        <a href="#">{t.site}</a>
        <button className="link" onClick={() => { try { sessionStorage.removeItem('riad-key') } catch { /* ignore */ } setKey(''); setList(null); setTyped('') }}>{t.signOut}</button>
        {tools}
      </div>
      {error && <p className="error" role="alert">{error} <button className="link" onClick={load}>{t.retry}</button></p>}
      {!list && !error && <p role="status">{t.loading}</p>}
      {list && <>
        <section aria-labelledby="today">
          <h1 id="today">{t.todayTitle}</h1>
          <dl className="today">
            {today3.map(([title, rows]) => <div key={title}><dt>{title}</dt><dd>{rows.length ? rows.map((s) => <span key={s.id}><bdi>{s.name}</bdi>{t.sep}{roomName(s.room)}</span>) : t.nobody}</dd></div>)}
            <div><dt>{t.sleeping}</dt><dd><bdi dir="ltr">{tonight} / {config.rooms.length}</bdi></dd></div>
          </dl>
        </section>

        <section aria-labelledby="requests">
          <h2 id="requests">{t.requests} ({waiting.length})</h2>
          {notice === 'requests' && <p className="error" role="alert">{t.clash}</p>}
          {told && <p className="told" role="status">{t.confirmed.replace('{n}', told.name)} <a className="button" href={whatsappUrl(told.phone, yes(told))} target="_blank" rel="noreferrer">{t.writeYes}</a></p>}
          {!waiting.length && <p className="muted">{t.noRequests}</p>}
          <ul className="asks">
            {waiting.map((s) => (
              <li key={s.id}>
                <p className="who"><strong><bdi>{s.name}</bdi></strong><strong><bdi>{money(s.total, lang)}</bdi></strong></p>
                <p>{roomName(s.room)}{t.sep}{guestCount(s.guests, lang)}<br />{span(s)}{t.sep}{nightCount(s.nights, lang)}
                  {s.extras.map((id) => <span key={id}><br />+ {config.extras.find((x) => x.id === id)?.name[lang] ?? id}</span>)}</p>
                {s.message && <blockquote dir="auto">{s.message}</blockquote>}
                <p className="reach"><a href={`tel:${s.phone}`} dir="ltr">{s.phone}</a> <a href={whatsappUrl(s.phone)} target="_blank" rel="noreferrer">WhatsApp</a></p>
                <div className="actions">
                  <button className="button" onClick={() => answer(s, 'confirmed')}>{t.confirm}</button>
                  <button className="button line" onClick={() => answer(s, 'cancelled')}>{t.refuse}</button>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="notes">
          <h2 id="notes">{t.notes} ({notes.filter((n) => !n.done).length})</h2>
          {!notes.length && <p className="muted">{t.noNotes}</p>}
          <ul className="asks">
            {notes.map((n) => (
              <li key={n.id} className={n.done ? 'done' : undefined}>
                <p className="who"><strong><bdi>{n.name}</bdi></strong><span className="muted">{n.done ? t.isDone : shortDate(today(config, n.at), lang)}</span></p>
                <blockquote dir="auto">{n.message}</blockquote>
                <p className="muted"><bdi dir="ltr">{n.contact}</bdi></p>
                <div className="actions">
                  <a className="button line" href={n.contact.includes('@') ? `mailto:${n.contact}` : whatsappUrl(n.contact)} target="_blank" rel="noreferrer">{t.reply}</a>
                  {n.done
                    ? <button className="link" onClick={() => window.confirm(t.confirmRemove) && change(`notes/${n.id}`, { method: 'DELETE' })}>{t.remove}</button>
                    : <button className="link" onClick={() => change(`notes/${n.id}`, { method: 'PATCH' })}>{t.markDone}</button>}
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="planning">
          <h2 id="planning">{t.planning}</h2>
          <div className="actions">
            <button className="button line" disabled={week === 0} onClick={() => setWeek(week - 1)}>{t.earlier}</button>
            <button className="button line" disabled={week === 50} onClick={() => setWeek(week + 1)}>{t.later}</button>
          </div>
          <table>
            <thead><tr><td />{dates.map((d) => <th scope="col" key={d}><small>{letter.format(new Date(`${d}T12:00:00Z`))}</small>{Number(d.slice(8))}</th>)}</tr></thead>
            <tbody>
              {config.rooms.map((r) => (
                <tr key={r.id}>
                  <th scope="row">{r.name[lang]}</th>
                  {dates.map((d) => {
                    const sold = on(upcoming, r.id, d)
                    const state = sold ? 'booked' : on(waiting, r.id, d) ? 'waiting' : 'freeNight'
                    const edges = sold ? `${sold.from === d ? ' start' : ''}${sold.to === addDays(d, 1) ? ' end' : ''}` : ''
                    return <td key={d}><span className={state + edges} title={sold ? sold.name ?? t.blocked : undefined}><span className="hidden">{t[state]}</span></span></td>
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="legend"><span><i className="booked start end" />{t.booked}</span><span><i className="waiting" />{t.waiting}</span><span><i className="freeNight" />{t.freeNight}</span></p>
        </section>

        <section aria-labelledby="upcoming">
          <h2 id="upcoming">{t.upcoming}</h2>
          {!upcoming.length && <p className="muted">{t.noUpcoming}</p>}
          <ul className="rows">
            {upcoming.map((s) => (
              <li key={s.id}>
                <p><strong>{roomName(s.room)}</strong>{t.sep}{span(s)}<br /><span className="muted">{s.blocked ? `${t.blocked}${s.message ? `: ${s.message}` : ''}` : <><bdi>{s.name}</bdi>{t.sep}<bdi dir="ltr">{s.phone}</bdi></>}</span></p>
                <button className="link" onClick={() => window.confirm(t.confirmCancel.replace('{n}', roomName(s.room))) && (s.blocked ? change(`stays/${s.id}`, { method: 'DELETE' }) : answer(s, 'cancelled'))}>{t.cancel}</button>
              </li>
            ))}
          </ul>
        </section>

        <div className="two">
          <section aria-labelledby="block">
            <h2 id="block">{t.blockTitle}</h2>
            <p className="muted">{t.blockHelp}</p>
            <form onSubmit={closeNights}>
              <label>{t.room}<select value={closing.room} onChange={(e) => setClosing({ ...closing, room: e.target.value })}>{config.rooms.map((r) => <option key={r.id} value={r.id}>{r.name[lang]}</option>)}</select></label>
              <div className="pair">
                <label>{t.arrival}<input type="date" required min={now} value={closing.from} onChange={(e) => setClosing({ ...closing, from: e.target.value })} /></label>
                <label>{t.departure}<input type="date" required min={addDays(closing.from || now, 1)} value={closing.to} onChange={(e) => setClosing({ ...closing, to: e.target.value })} /></label>
              </div>
              <label>{t.note}<input maxLength="100" value={closing.message} onChange={(e) => setClosing({ ...closing, message: e.target.value })} /></label>
              {notice === 'block' && <p className="error" role="alert">{t.clash}</p>}
              <button className="button">{t.blockSend}</button>
            </form>
          </section>
          <section aria-labelledby="sync">
            <h2 id="sync">{t.sync}</h2>
            <p className="muted">{t.syncText}</p>
            <ul className="rows">
              {config.rooms.map((r) => <li key={r.id}><p><strong>{r.name[lang]}</strong><br /><small dir="ltr">/api/calendar/{r.id}.ics</small></p><button className="link" onClick={() => copy(r.id)}>{copied === r.id ? t.copied : t.copy}</button></li>)}
            </ul>
          </section>
        </div>
      </>}
    </main>
  )
}
