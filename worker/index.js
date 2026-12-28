// The server: a Cloudflare Worker with a D1 (SQLite) database. It only handles /api/*.
import { guard } from './guard.js'
import config from '../site.config.json' with { type: 'json' }
import { AHEAD_DAYS, addDays, checkNote, checkRequest, daysBetween, isDate, today } from '../shared/rules.js'

const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const sha256 = async (value) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))

// Requests stay "new" and block nothing. Only "confirmed" rows make a room unavailable.
const overlapping = `SELECT 1 FROM stays AS other WHERE other.status = 'confirmed' AND other.room = ? AND other.from_day < ? AND ? < other.to_day`

/** Compares hashes so the answer time does not reveal the password. */
async function isOwner(request, env) {
  if (!env.OWNER_KEY) return false
  // Headers only carry plain letters, so the page encodes the password (accents, Arabic).
  let given
  try { given = decodeURIComponent((request.headers.get('Authorization') ?? '').replace(/^Bearer /, '')) } catch { return false }
  const [a, b] = await Promise.all([sha256(given), sha256(env.OWNER_KEY)])
  return a.reduce((diff, byte, i) => diff | (byte ^ b[i]), 0) === 0
}

const readBody = async (request) => {
  const raw = await request.text()
  if (raw.length > 4_000) return null
  try { return JSON.parse(raw) } catch { return null }
}

async function create(request, env, now) {
  const body = await readBody(request)
  // Robots fill the hidden field; they are told all went well and nothing is saved.
  if (body?.website) return json({ ok: true }, 201)
  const { request: entry, errors } = checkRequest(config, body, now)
  if (errors) return json({ error: 'invalid', fields: errors }, 400)

  const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM stays WHERE phone = ? AND created_at > ?').bind(entry.phone, now - 600_000).first()
  if (recent.n >= 3) return json({ error: 'too-many' }, 429)
  if (await env.DB.prepare(overlapping).bind(entry.room, entry.to, entry.from).first()) return json({ error: 'taken' }, 409)

  // Personal details are deleted 90 days after the stay.
  await env.DB.prepare('DELETE FROM stays WHERE to_day < ?').bind(addDays(today(config, now), -90)).run()
  await env.DB.prepare('INSERT INTO stays (created_at, status, room, from_day, to_day, phone, data) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(now, 'new', entry.room, entry.from, entry.to, entry.phone, JSON.stringify(entry)).run()
  return json({ total: entry.total }, 201)
}

async function createNote(request, env, now) {
  const body = await readBody(request)
  if (body?.website) return json({ ok: true }, 201)
  const { note, errors } = checkNote(body)
  if (errors) return json({ error: 'invalid', fields: errors }, 400)
  const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM notes WHERE contact = ? AND created_at > ?').bind(note.contact, now - 600_000).first()
  if (recent.n >= 3) return json({ error: 'too-many' }, 429)
  // Messages are deleted after 180 days.
  await env.DB.prepare('DELETE FROM notes WHERE created_at < ?').bind(now - 180 * 86_400_000).run()
  await env.DB.prepare('INSERT INTO notes (created_at, contact, data) VALUES (?, ?, ?)').bind(now, note.contact, JSON.stringify(note)).run()
  return json({ ok: true }, 201)
}

/** The owner closes nights sold on another site or by phone, or for repairs. */
async function block(request, env, now) {
  const body = await readBody(request)
  const room = config.rooms.find((r) => r.id === body?.room)
  const { from, to } = body ?? {}
  if (!room || !isDate(from) || !isDate(to) || to <= today(config, now) || daysBetween(from, to) < 1 || daysBetween(from, to) > AHEAD_DAYS) return json({ error: 'invalid' }, 400)
  const data = JSON.stringify({ blocked: true, message: String(body.message ?? '').trim().slice(0, 100) })
  const row = await env.DB.prepare(`INSERT INTO stays (created_at, status, room, from_day, to_day, phone, data)
    SELECT ?, 'confirmed', ?, ?, ?, '', ? WHERE NOT EXISTS (${overlapping}) RETURNING id`)
    .bind(now, room.id, from, to, data, room.id, to, from).first()
  return row ? json(row, 201) : json({ error: 'taken' }, 409)
}

async function setStatus(request, env, id) {
  const { status } = await readBody(request) ?? {}
  if (status !== 'confirmed' && status !== 'cancelled') return json({ error: 'invalid' }, 400)
  const found = await env.DB.prepare('SELECT room, from_day, to_day FROM stays WHERE id = ?').bind(id).first()
  if (!found) return json({ error: 'not-found' }, 404)
  // One statement, so two confirmations at the same moment cannot both take the room.
  const row = status === 'cancelled'
    ? await env.DB.prepare(`UPDATE stays SET status = 'cancelled' WHERE id = ? RETURNING id, status`).bind(id).first()
    : await env.DB.prepare(`UPDATE stays SET status = 'confirmed' WHERE id = ? AND NOT EXISTS (${overlapping} AND other.id <> ?) RETURNING id, status`)
      .bind(id, found.room, found.to_day, found.from_day, id).first()
  return row ? json(row) : json({ error: 'taken' }, 409)
}

const busyNights = async (env, now) => (await env.DB.prepare(`SELECT id, room, from_day AS "from", to_day AS "to" FROM stays WHERE status = 'confirmed' AND to_day > ? ORDER BY from_day`).bind(today(config, now)).all()).results

/** A calendar that Airbnb and Booking.com can import, so they close the nights sold here. */
async function calendar(env, room, now) {
  const stamp = new Date(now).toISOString().replace(/[-:]|\.\d+/g, '')
  const plain = (date) => date.replaceAll('-', '')
  const events = (await busyNights(env, now)).filter((b) => b.room === room).flatMap((b) => [
    'BEGIN:VEVENT', `UID:${b.id}@riad-fnar`, `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${plain(b.from)}`, `DTEND;VALUE=DATE:${plain(b.to)}`, 'SUMMARY:Reserved', 'END:VEVENT',
  ])
  const text = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Riad Fnar//Rooms//EN', ...events, 'END:VCALENDAR', ''].join('\r\n')
  return new Response(text, { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store' } })
}

export async function handle(request, env, now = Date.now()) {
  const { pathname } = new URL(request.url)
  const route = `${request.method} ${pathname}`
  if (route === 'POST /api/requests') return create(request, env, now)
  if (route === 'POST /api/notes') return createNote(request, env, now)
  // Public: which rooms are taken on which nights. No names, no phones.
  if (route === 'GET /api/busy') return json((await busyNights(env, now)).map(({ room, from, to }) => ({ room, from, to })))
  const feed = route.match(/^GET \/api\/calendar\/([a-z]+)\.ics$/)
  if (feed && config.rooms.some((r) => r.id === feed[1])) return calendar(env, feed[1], now)

  if (pathname.startsWith('/api/owner/')) {
    if (!(await isOwner(request, env))) return json({ error: 'password' }, 401)
    if (route === 'GET /api/owner/stays') {
      const { results } = await env.DB.prepare('SELECT id, status, room, from_day, to_day, data FROM stays WHERE to_day >= ? ORDER BY from_day, id LIMIT 1000').bind(today(config, now)).all()
      return json(results.map((r) => ({ ...JSON.parse(r.data), id: r.id, status: r.status, room: r.room, from: r.from_day, to: r.to_day })))
    }
    if (route === 'POST /api/owner/blocks') return block(request, env, now)
    if (route === 'GET /api/owner/notes') {
      const { results } = await env.DB.prepare('SELECT id, created_at, done, data FROM notes ORDER BY done, id DESC LIMIT 200').all()
      return json(results.map((r) => ({ ...JSON.parse(r.data), id: r.id, at: r.created_at, done: r.done === 1 })))
    }
    const note = route.match(/^(PATCH|DELETE) \/api\/owner\/notes\/(\d+)$/)
    if (note) {
      await env.DB.prepare(note[1] === 'PATCH' ? 'UPDATE notes SET done = 1 WHERE id = ?' : 'DELETE FROM notes WHERE id = ?').bind(Number(note[2])).run()
      return json({ ok: true })
    }
    const one = route.match(/^(PATCH|DELETE) \/api\/owner\/stays\/(\d+)$/)
    if (one?.[1] === 'PATCH') return setStatus(request, env, Number(one[2]))
    if (one) {
      await env.DB.prepare('DELETE FROM stays WHERE id = ?').bind(Number(one[2])).run()
      return json({ ok: true })
    }
  }
  return json({ error: 'not-found' }, 404)
}

export default { fetch: (request, env) => guard('riad-fnar', request, env, () => handle(request, env)) }
