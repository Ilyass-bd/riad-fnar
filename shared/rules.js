// Rules used by both the page and the server.
// A stay goes from the arrival day to the departure day. The room is free again on the departure day.
export const MAX_NIGHTS = 21
export const AHEAD_DAYS = 365

/** Guests come from everywhere: +33 6…, 0033 6… or a Moroccan 06…. Returns +XXXXXXXX or null. */
export function cleanPhone(value) {
  const digits = String(value ?? '').replace(/[\s.()-]/g, '').replace(/^00/, '+')
  if (/^0[5-7]\d{8}$/.test(digits)) return `+212${digits.slice(1)}`
  return /^\+[1-9]\d{7,14}$/.test(digits) ? digits : null
}

export const addDays = (date, n) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
export const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)
export const today = (config, now = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: config.timeZone }).format(now)

export const isDate = (v) => /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`)) && addDays(v, 0) === v

/** How many nights a stay lasts, or 0 when the two dates cannot be booked. */
export function nightsOf(config, from, to, now = Date.now()) {
  const first = today(config, now)
  if (!isDate(from) || !isDate(to) || from < first || to > addDays(first, AHEAD_DAYS)) return 0
  const nights = daysBetween(from, to)
  return nights >= 1 && nights <= MAX_NIGHTS ? nights : 0
}

/** True when that room already has a confirmed stay on one of those nights. */
export const taken = (busy, room, from, to) => busy.some((b) => b.room === room && from < b.to && b.from < to)

/** The first arrival day, from `from` on, when the room is free for that many nights. */
export function nextFree(config, busy, room, from, nights, now = Date.now()) {
  for (let day = from; nightsOf(config, day, addDays(day, nights), now); day = addDays(day, 1)) {
    if (!taken(busy, room, day, addDays(day, nights))) return day
  }
  return null
}

/** Every line of the price. The page shows it and the server saves it. */
export function priceOf(config, room, nights, guests, chosen = []) {
  const stay = room.price * nights
  const extras = config.extras.filter((x) => chosen.includes(x.id)).map((x) => ({ id: x.id, price: x.price * (x.per === 'guest' ? guests : 1) }))
  const tax = config.touristTax * guests * nights
  return { stay, extras, tax, total: stay + tax + extras.reduce((sum, x) => sum + x.price, 0) }
}

/** A request: { request } when it is complete, otherwise { errors: [field] }. */
export function checkRequest(config, body, now = Date.now()) {
  const room = config.rooms.find((r) => r.id === body?.room)
  const nights = nightsOf(config, body?.from, body?.to, now)
  const guests = Number.isInteger(body?.guests) && body.guests >= 1 && (!room || body.guests <= room.guests) ? body.guests : 0
  const name = String(body?.name ?? '').trim().slice(0, 60)
  const phone = cleanPhone(body?.phone)
  const errors = [!room && 'room', !nights && 'dates', !guests && 'guests', !name && 'name', !phone && 'phone'].filter(Boolean)
  if (errors.length) return { errors }
  const extras = config.extras.map((x) => x.id).filter((id) => Array.isArray(body.extras) && body.extras.includes(id))
  // The price is worked out here, never taken from the browser.
  const { total } = priceOf(config, room, nights, guests, extras)
  const lang = ['fr', 'en', 'ar'].includes(body.lang) ? body.lang : 'fr'
  return { request: { lang, room: room.id, from: body.from, to: body.to, nights, guests, extras, total, name, phone, message: String(body.message ?? '').trim().slice(0, 300) } }
}

/** A phone number or an e-mail address, tidied, or null. */
export function cleanContact(value) {
  const text = String(value ?? '').trim()
  return /^[^\s@<>?&]+@[^\s@<>?&]+\.[^\s@<>?&]{2,}$/.test(text) && text.length <= 100 ? text.toLowerCase() : cleanPhone(text)
}

/** A message to the house: { note } or { errors: [field] }. */
export function checkNote(body) {
  const message = String(body?.message ?? '').trim().slice(0, 800)
  const name = String(body?.name ?? '').trim().slice(0, 60)
  const contact = cleanContact(body?.contact)
  const errors = [message.length < 5 && 'message', !name && 'name', !contact && 'contact'].filter(Boolean)
  return errors.length ? { errors } : { note: { message, name, contact } }
}

export const whatsappUrl = (number, text = '') => `https://wa.me/${number.replace(/\D/g, '')}${text ? `?text=${encodeURIComponent(text)}` : ''}`
