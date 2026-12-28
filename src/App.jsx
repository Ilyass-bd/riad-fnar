import { useCallback, useEffect, useState } from 'react'
import config from '../site.config.json'
import { AHEAD_DAYS, addDays, isDate, nightsOf, taken, today } from '../shared/rules.js'
import { guestCount, money, nightCount, roomsFree, strings } from './i18n.js'
import Plan from './Plan.jsx'
import Booking from './Booking.jsx'
import Write from './Write.jsx'
import Owner from './Owner.jsx'
import MadeBy from './MadeBy.jsx'

const languages = { fr: ['FR', 'Français'], en: ['EN', 'English'], ar: ['ع', 'العربية'] }
const read = (key) => { try { return localStorage.getItem(key) } catch { return null } }
const write = (key, value) => { try { localStorage.setItem(key, value) } catch { /* private browsing */ } }
const firstLang = () => [read('riad-lang'), ...navigator.languages].map((c) => c?.slice(0, 2)).find((c) => strings[c]) ?? 'fr'
// With no saved choice, the page follows the phone's light or dark setting.
const firstDark = () => (read('riad-theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark'
const most = Math.max(...config.rooms.map((r) => r.guests))

export default function App() {
  const [lang, setLang] = useState(firstLang)
  const [dark, setDark] = useState(firstDark)
  const [hash, setHash] = useState(location.hash)
  const first = today(config)
  const [from, setFrom] = useState(() => addDays(first, 7))
  const [to, setTo] = useState(() => addDays(first, 10))
  const [guests, setGuests] = useState(2)
  const [busy, setBusy] = useState(null) // null until the taken nights are known
  const [offline, setOffline] = useState(false)
  const [room, setRoom] = useState(null)
  const t = strings[lang]
  const nights = nightsOf(config, from, to)

  const loadBusy = useCallback(async () => {
    try {
      const reply = await fetch('/api/busy')
      if (!reply.ok) throw new Error()
      setBusy(await reply.json())
      setOffline(false)
    } catch { setOffline(true); setBusy((known) => known ?? []) }
  }, [])
  useEffect(() => { loadBusy() }, [loadBusy, hash])
  useEffect(() => {
    const follow = () => setHash(location.hash)
    window.addEventListener('hashchange', follow)
    return () => window.removeEventListener('hashchange', follow)
  }, [])
  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
  }, [lang])
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.querySelector('meta[name="theme-color"]').content = dark ? '#0a1f1a' : '#f8ebe8'
  }, [dark])

  const state = (r) => r.guests < guests ? 'small' : !busy ? 'wait' : !nights || taken(busy, r.id, from, to) ? 'dark' : 'lit'
  const free = config.rooms.filter((r) => state(r) === 'lit').length
  const open = (r) => !busy ? null : nights ? setRoom(r) : document.getElementById('to').focus()
  const changeFrom = (day) => {
    setFrom(day)
    // Keep the same number of nights when the arrival moves past the departure.
    if (isDate(day) && day >= to) setTo(addDays(day, nights || 1))
  }

  const tools = (
    <div className="tools">
      <div role="group" aria-label={t.language} className="languages">
        {Object.entries(languages).map(([code, [label, full]]) => <button key={code} lang={code} aria-label={full} aria-pressed={lang === code} onClick={() => { setLang(code); write('riad-lang', code) }}>{label}</button>)}
      </div>
      <button className="theme" aria-label={t.darkMode} aria-pressed={dark} onClick={() => { setDark(!dark); write('riad-theme', dark ? 'light' : 'dark') }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {dark ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.500 1.500M17.500 17.500L19 19M19 5l-1.500 1.500M6.500 17.500L5 19" /></> : <path d="M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500z" />}
        </svg>
      </button>
    </div>
  )

  if (hash === '#/owner') return <Owner t={t} lang={lang} tools={tools} />

  return (
    <>
      <a className="skip" href="#rooms">{t.skip}</a>
      <header className="top">
        <a href="#" className="brand"><img src="/logo.svg" alt="" width="38" height="38" /><bdi>{config.name}</bdi></a>
        <nav aria-label={t.nav}><a href="#rooms">{t.navRooms}</a><a href="#house">{t.navHouse}</a><a href="#write">{t.navWrite}</a></nav>
        {tools}
      </header>

      <main>
        <section className="welcome">
          <div className="view">
            <img src="/photos/patio.webp" alt="" width="1000" height="1300" fetchPriority="high" />
            <h1>{t.title}</h1>
          </div>
          <div className="choose">
            <div className="dates">
              <label>{t.arrival}<input type="date" min={first} max={addDays(first, AHEAD_DAYS - 1)} value={from} onChange={(e) => changeFrom(e.target.value)} /></label>
              <label>{t.departure}<input id="to" type="date" min={isDate(from) ? addDays(from, 1) : first} max={addDays(first, AHEAD_DAYS)} value={to} onChange={(e) => setTo(e.target.value)} /></label>
              <label>{t.guests}<select value={guests} onChange={(e) => setGuests(Number(e.target.value))}>{Array.from({ length: most }, (_, i) => <option key={i} value={i + 1}>{guestCount(i + 1, lang)}</option>)}</select></label>
            </div>
            <div className="status" role="status">
              {!busy ? <p>{t.loading}</p> : nights ? <p><strong>{roomsFree(free, lang)}</strong>{t.sep}{nightCount(nights, lang)}</p> : <p className="error">{t.badDates}</p>}
              {busy && nights > 0 && <p className="muted">{offline ? t.offline : free ? t.planHelp : t.noneText}</p>}
            </div>
            <Plan t={t} lang={lang} state={state} open={open} />
          </div>
        </section>

        <section id="rooms" className="wrap" aria-labelledby="rooms-title">
          <h2 id="rooms-title">{t.rooms}</h2>
          <ul className="rooms">
            {config.rooms.map((r) => {
              const now = state(r)
              return (
                <li key={r.id} className={r.id}>
                  <img src={r.photo} alt="" width="1200" height="800" loading="lazy" />
                  <div>
                    <h3>{r.name[lang]}</h3>
                    <p>{r.line[lang]}</p>
                    <p className="muted">{r.bed[lang]}{t.sep}{t.surface.replace('{n}', r.size)}{t.sep}{t.upTo.replace('{g}', guestCount(r.guests, lang)).toLocaleLowerCase(lang)}</p>
                    <p className="offer"><bdi>{t.perNight.replace('{p}', money(r.price, lang))}</bdi>{now !== 'wait' && <span className={`lamp ${now}`}>{now === 'lit' ? t.lit : now === 'small' ? t.small : t.dark}</span>}</p>
                    <button className={now === 'lit' ? 'button' : 'button line'} onClick={() => open(r)}>{(now === 'dark' ? t.seeWhen : t.see).replace('{r}', r.name[lang])}</button>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>

        <section id="house" className="house" aria-labelledby="house-title">
          <img src="/photos/salon.webp" alt="" width="1300" height="840" loading="lazy" />
          <div>
            <h2 id="house-title">{t.house}</h2>
            <p>{t.houseText}</p>
            <dl>
              <div><dt>{t.checkIn}</dt><dd>{t.fromTime.replace('{h}', config.checkIn)}</dd></div>
              <div><dt>{t.checkOut}</dt><dd>{t.untilTime.replace('{h}', config.checkOut)}</dd></div>
              <div><dt>{t.pay}</dt><dd>{t.payText}</dd></div>
              <div><dt>{t.cancelTitle}</dt><dd>{t.cancelText.replace('{n}', config.cancelDays)}</dd></div>
              <div><dt>{t.find}</dt><dd>{t.findText}</dd></div>
            </dl>
          </div>
        </section>

        <Write t={t} lang={lang} />
      </main>

      <footer>
        <div className="wrap">
          <p className="brand"><img src="/logo.svg" alt="" width="38" height="38" /><bdi>{config.name}</bdi></p>
          <address>{config.address[lang]}<br /><a href={`tel:${config.phone.replace(/\s/g, '')}`} dir="ltr">{config.phone}</a><br /><a href="#write">{t.navWrite}</a></address>
          <p className="muted">{t.sample}<br /><a href="#/owner">{t.owner}</a></p>
        </div>
      <MadeBy lang={lang} /></footer>

      {room && nights > 0 && <Booking key={room.id} t={t} lang={lang} room={room} state={state(room)} stay={{ from, to, nights, guests }} busy={busy} setDates={(a, b) => { setFrom(a); setTo(b) }} close={() => { setRoom(null); loadBusy() }} reload={loadBusy} />}
    </>
  )
}
