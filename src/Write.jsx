import { useEffect, useRef, useState } from 'react'
import config from '../site.config.json'
import { checkNote, whatsappUrl } from '../shared/rules.js'

/** One message, two ways to send it: on this site, or on WhatsApp. The guest chooses. */
export default function Write({ t, lang }) {
  const [form, setForm] = useState({ message: '', name: '', contact: '', website: '' })
  const [way, setWay] = useState('site')
  const [errors, setErrors] = useState([])
  const [step, setStep] = useState('edit')
  const done = useRef(null)
  useEffect(() => { if (step === 'ok') done.current.focus() }, [step])

  const field = (name) => ({ name, value: form[name], onChange: (e) => setForm({ ...form, [name]: e.target.value }), 'aria-invalid': errors.includes(name) || undefined, 'aria-describedby': errors.includes(name) ? `note-${name}` : undefined })
  const problem = (name) => errors.includes(name) && <span className="error" id={`note-${name}`}>{t.noteErrors[name]}</span>

  async function send(e) {
    e.preventDefault()
    const target = e.currentTarget
    const found = form.website ? [] : checkNote(form).errors ?? []
    setErrors(found)
    if (found.length) return target.querySelector(`[name="${found[0]}"]`).focus()
    setStep('sending')
    try {
      const reply = await fetch('/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...form, lang }) })
      setStep(reply.ok ? 'ok' : reply.status === 429 ? 'noteTooMany' : 'noteFailed')
    } catch { setStep('noteFailed') }
  }

  return (
    <section id="write" className="wrap write" aria-labelledby="write-title">
      <div>
        <h2 id="write-title">{t.navWrite}</h2>
        <p>{t.writeText}</p>
      </div>
      {step === 'ok' ? (
        <div role="status">
          <h3 ref={done} tabIndex={-1}>{t.noteOk}</h3>
          <p>{t.noteOkText} <bdi dir="ltr">{form.contact}</bdi></p>
          <button className="button line" onClick={() => { setForm({ ...form, message: '' }); setStep('edit') }}>{t.noteAgain}</button>
        </div>
      ) : (
        <form onSubmit={send} noValidate>
          <label>{t.noteMessage}<textarea rows="4" maxLength="800" dir="auto" {...field('message')} />{problem('message')}</label>
          <fieldset>
            <legend>{t.how}</legend>
            <div className="ways">
              {['site', 'whatsapp'].map((id) => (
                <label key={id}><input type="radio" name="way" checked={way === id} onChange={() => setWay(id)} /><span><strong>{t.ways[id][0]}</strong><small>{t.ways[id][1]}</small></span></label>
              ))}
            </div>
          </fieldset>
          {way === 'site' ? <>
            <div className="pair">
              <label>{t.name}<input autoComplete="name" maxLength="60" {...field('name')} />{problem('name')}</label>
              <label>{t.contact}<input dir="ltr" maxLength="100" {...field('contact')} />{problem('contact')}</label>
            </div>
            <label className="trap" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" {...field('website')} /></label>
            {['noteFailed', 'noteTooMany'].includes(step) && <p className="error" role="alert">{t[step]}</p>}
            <button className="button" disabled={step === 'sending'}>{step === 'sending' ? t.sending : t.noteSend}</button>
          </> : <a className="button" href={whatsappUrl(config.whatsappNumber, form.message.trim() || t.helloNote.replace('{s}', config.name))} target="_blank" rel="noreferrer">{t.openWhatsapp}</a>}
        </form>
      )}
    </section>
  )
}
