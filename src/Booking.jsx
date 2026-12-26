import { useEffect, useRef, useState } from 'react'
import config from '../site.config.json'
import { addDays, checkRequest, nextFree, priceOf, whatsappUrl } from '../shared/rules.js'
import { guestCount, money, nightCount, shortDate } from './i18n.js'

/** The sheet that opens from a room: its price for these dates, then the request. */
export default function Booking({ t, lang, room, state, stay, busy, setDates, close, reload }) {
  const { from, to, nights, guests } = stay
  const [form, setForm] = useState({ name: '', phone: '', message: '', website: '' })
  const [extras, setExtras] = useState([])
  const [errors, setErrors] = useState([])
  const [step, setStep] = useState('edit')
  const sheet = useRef(null)
  const done = useRef(null)
  useEffect(() => { if (!sheet.current.open) sheet.current.showModal() }, [])
  useEffect(() => { if (step === 'ok') done.current.focus() }, [step])

  const roomName = room.name[lang]
  const price = priceOf(config, room, nights, guests, extras)
  const field = (name) => ({ name, value: form[name], onChange: (e) => setForm({ ...form, [name]: e.target.value }), 'aria-invalid': errors.includes(name) || undefined, 'aria-describedby': errors.includes(name) ? `err-${name}` : undefined })
  const problem = (name) => errors.includes(name) && <span className="error" id={`err-${name}`}>{t.errors[name]}</span>
  const write = <span className="reach"><a href="#write" onClick={() => sheet.current.close()}>{t.writeHere}</a><a href={whatsappUrl(config.whatsappNumber, t.hello.replace('{s}', config.name))} target="_blank" rel="noreferrer">{t.ask}</a></span>

  async function send(e) {
    e.preventDefault()
    const target = e.currentTarget
    const body = { ...form, lang, room: room.id, from, to, guests, extras }
    const found = form.website ? [] : checkRequest(config, body).errors ?? []
    setErrors(found)
    if (found.length) return target.querySelector(`[name="${found[0]}"]`)?.focus()
    setStep('sending')
    try {
      const reply = await fetch('/api/requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      setStep(reply.ok ? 'ok' : reply.status === 429 ? 'tooMany' : reply.status === 409 ? 'gone' : 'failed')
      if (reply.status === 409) reload()
    } catch { setStep('failed') }
  }

  let content
  if (step === 'ok') content = (
    <div role="status">
      <h2 ref={done} tabIndex={-1}>{t.ok}</h2>
      <p>{t.okText.replace('{n}', form.name.trim()).split('{p}').map((part, i) => i ? <span key={i}><bdi dir="ltr">{form.phone}</bdi>{part}</span> : part)}</p>
      <button className="button" onClick={close}>{t.close}</button>
    </div>
  )
  else if (state === 'small') content = <><h2>{t.smallTitle.replace('{r}', roomName)}</h2><p>{t.smallText.replace('{g}', guestCount(room.guests, lang))}</p><p>{write}</p></>
  else if (state === 'dark' && step !== 'gone') {
    const day = nextFree(config, busy, room.id, from, nights)
    content = <>
      <h2>{t.busyTitle.replace('{r}', roomName)}</h2>
      <p>{(day ? t.freeFrom : t.neverFree).replace('{n}', nightCount(nights, lang)).replace('{d}', day ? shortDate(day, lang) : '')}</p>
      {day && <button className="button" onClick={() => setDates(day, addDays(day, nights))}>{t.takeDates}</button>}
    </>
  }
  else content = (
    <form onSubmit={send} noValidate>
      <h2>{roomName}</h2>
      <p>{shortDate(from, lang)} <span aria-hidden="true">{lang === 'ar' ? '←' : '→'}</span> {shortDate(to, lang)}<br />{nightCount(nights, lang)}{t.sep}{guestCount(guests, lang)}</p>
      <fieldset>
        <legend>{t.extras}</legend>
        {config.extras.map((x) => (
          <label className="extra" key={x.id}>
            <input type="checkbox" checked={extras.includes(x.id)} onChange={(e) => setExtras(e.target.checked ? [...extras, x.id] : extras.filter((id) => id !== x.id))} />
            <span>{x.name[lang]}</span><bdi>{money(x.price * (x.per === 'guest' ? guests : 1), lang)}</bdi>
          </label>
        ))}
      </fieldset>
      <dl className="price">
        <div><dt>{t.room}{t.sep}{nightCount(nights, lang)}</dt><dd><bdi>{money(price.stay, lang)}</bdi></dd></div>
        <div><dt>{t.breakfast}</dt><dd>{t.included}</dd></div>
        {price.extras.map((x) => <div key={x.id}><dt>{config.extras.find((e) => e.id === x.id).name[lang]}</dt><dd><bdi>{money(x.price, lang)}</bdi></dd></div>)}
        <div><dt>{t.tax}</dt><dd><bdi>{money(price.tax, lang)}</bdi></dd></div>
        <div className="sum"><dt>{t.total}</dt><dd><bdi>{money(price.total, lang)}</bdi></dd></div>
      </dl>
      <label>{t.name}<input autoComplete="name" maxLength="60" {...field('name')} />{problem('name')}</label>
      <label>{t.phone}<input type="tel" dir="ltr" autoComplete="tel" placeholder={t.phoneHint} {...field('phone')} />{problem('phone')}</label>
      <label>{t.message}<textarea rows="2" maxLength="300" {...field('message')} /></label>
      <label className="trap" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" {...field('website')} /></label>
      {errors.includes('dates') && <p className="error" role="alert">{t.errors.dates}</p>}
      {['failed', 'tooMany', 'gone'].includes(step) && <p className="error" role="alert">{t[step]} {write}</p>}
      <button className="button" disabled={step === 'sending' || step === 'gone'}>{step === 'sending' ? t.sending : t.send}</button>
      <p className="muted">{t.noCard}</p>
    </form>
  )

  return (
    <dialog ref={sheet} className="sheet" onClose={close} onClick={(e) => e.target === sheet.current && sheet.current.close()} aria-label={roomName}>
      <div>
        <button className="close" onClick={() => sheet.current.close()} aria-label={t.close}><svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16" /></svg></button>
        <img src={room.photo} alt="" width="1200" height="800" />
        <div className="body">{content}</div>
      </div>
    </dialog>
  )
}
