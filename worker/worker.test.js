// Runs the server against a real SQLite database in memory, shaped like Cloudflare D1.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { handle } from './index.js'
import config from '../site.config.json' with { type: 'json' }
import { cleanContact, cleanPhone, nextFree, nightsOf, priceOf, taken } from '../shared/rules.js'
import { nightCount, strings } from '../src/i18n.js'

function env() {
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'))
  const prepare = (sql) => {
    let values = []
    const statement = {
      bind: (...v) => { values = v; return statement },
      first: async () => db.prepare(sql).get(...values) ?? null,
      all: async () => ({ results: db.prepare(sql).all(...values) }),
      run: async () => db.prepare(sql).run(...values),
    }
    return statement
  }
  return { DB: { prepare }, OWNER_KEY: 'clé-مفتاح' }
}

const noon = Date.parse('2026-12-26T12:00:00Z')
const call = (e, method, path, body, key, now = noon) => handle(new Request(`http://test${path}`, {
  method, body: body && JSON.stringify(body), headers: key ? { Authorization: `Bearer ${encodeURIComponent(key)}` } : {},
}), e, now)
const owner = (e, method, path, body) => call(e, method, `/api/owner/${path}`, body, 'clé-مفتاح')
const entry = { name: 'Test', phone: '+33 6 00 00 00 00', room: 'safran', from: '2027-01-04', to: '2027-01-07', guests: 2 }
const other = { ...entry, phone: '0611111111' }
const list = async (e) => (await owner(e, 'GET', 'stays')).json()
const busy = async (e) => (await call(e, 'GET', '/api/busy')).json()

test('a request blocks nothing until the owner confirms it', async () => {
  const e = env()
  assert.equal((await call(e, 'POST', '/api/requests', { ...entry, total: 1, lang: 'en' })).status, 201)
  assert.equal((await call(e, 'POST', '/api/requests', other)).status, 201)
  assert.deepEqual(await busy(e), [])
  const [first, second] = await list(e)
  // 3 × 850 + tax of 25 × 2 × 3: the price sent by the browser is ignored.
  assert.deepEqual([first.phone, first.nights, first.total, first.status, first.lang, second.lang], ['+33600000000', 3, 2700, 'new', 'en', 'fr'])
  assert.equal((await owner(e, 'PATCH', `stays/${first.id}`, { status: 'confirmed' })).status, 200)
  assert.deepEqual(await busy(e), [{ room: 'safran', from: '2027-01-04', to: '2027-01-07' }])
  assert.equal((await owner(e, 'PATCH', `stays/${second.id}`, { status: 'confirmed' })).status, 409)
  assert.equal((await call(e, 'POST', '/api/requests', { ...entry, phone: '0622222222', from: '2027-01-06', to: '2027-01-08' })).status, 409)
  // A new guest can arrive on the departure day, and other rooms stay free.
  assert.equal((await call(e, 'POST', '/api/requests', { ...other, from: '2027-01-07', to: '2027-01-08' })).status, 201)
  assert.equal((await call(e, 'POST', '/api/requests', { ...other, room: 'cedre' })).status, 201)
  await owner(e, 'PATCH', `stays/${first.id}`, { status: 'cancelled' })
  assert.equal((await owner(e, 'PATCH', `stays/${second.id}`, { status: 'confirmed' })).status, 200)
})

test('the owner can close nights and free them; the calendar follows', async () => {
  const e = env()
  const nights = { room: 'menthe', from: '2026-12-26', to: '2026-12-29', message: 'Airbnb Mme X' }
  const made = await owner(e, 'POST', 'blocks', nights)
  assert.equal(made.status, 201)
  assert.equal((await owner(e, 'POST', 'blocks', nights)).status, 409)
  assert.equal((await owner(e, 'POST', 'blocks', { ...nights, to: nights.from })).status, 400)
  assert.equal((await owner(e, 'POST', 'blocks', { room: 'menthe' })).status, 400)
  const feed = await call(e, 'GET', '/api/calendar/menthe.ics')
  const text = await feed.text()
  assert.match(feed.headers.get('Content-Type'), /text\/calendar/)
  assert.match(text, /DTSTART;VALUE=DATE:20261226\r\nDTEND;VALUE=DATE:20261229/)
  assert.doesNotMatch(text, /Mme X/)
  assert.doesNotMatch(await (await call(e, 'GET', '/api/calendar/safran.ics')).text(), /VEVENT/)
  assert.equal((await call(e, 'GET', '/api/calendar/cave.ics')).status, 404)
  await owner(e, 'DELETE', `stays/${(await made.json()).id}`)
  assert.deepEqual(await busy(e), [])
})

test('only the owner reads or changes stays', async () => {
  const e = env()
  assert.equal((await call(e, 'GET', '/api/owner/stays')).status, 401)
  assert.equal((await call(e, 'GET', '/api/owner/stays', null, 'wrong')).status, 401)
  assert.equal((await call(e, 'POST', '/api/owner/blocks', { room: 'menthe' })).status, 401)
  assert.equal((await call({ DB: e.DB }, 'GET', '/api/owner/stays', null, '')).status, 401)
})

test('bad or repeated requests are refused, robots are ignored', async () => {
  const e = env()
  const bad = await call(e, 'POST', '/api/requests', { name: ' ', phone: '1', room: 'x', from: 'x' })
  assert.deepEqual((await bad.json()).fields, ['room', 'dates', 'guests', 'name', 'phone'])
  assert.deepEqual((await (await call(e, 'POST', '/api/requests', { ...entry, guests: 3 })).json()).fields, ['guests'])
  await call(e, 'POST', '/api/requests', { ...entry, website: 'spam' })
  assert.equal((await list(e)).length, 0)
  for (let i = 0; i < 3; i++) await call(e, 'POST', '/api/requests', entry)
  assert.equal((await call(e, 'POST', '/api/requests', entry)).status, 429)
})

test('a guest can write on the site; only the owner reads it', async () => {
  const e = env()
  const note = { name: 'Test', contact: 'Guest@Example.com', message: 'Is there a lift?' }
  assert.equal((await call(e, 'POST', '/api/notes', note)).status, 201)
  await call(e, 'POST', '/api/notes', { ...note, website: 'spam' })
  assert.deepEqual((await (await call(e, 'POST', '/api/notes', { contact: 'x' })).json()).fields, ['message', 'name', 'contact'])
  assert.equal((await call(e, 'GET', '/api/owner/notes')).status, 401)
  const read = async () => (await owner(e, 'GET', 'notes')).json()
  const [saved, ...rest] = await read()
  assert.deepEqual([saved.contact, saved.message, saved.done, rest.length], ['guest@example.com', note.message, false, 0])
  assert.equal((await call(e, 'DELETE', `/api/owner/notes/${saved.id}`)).status, 401)
  await owner(e, 'PATCH', `notes/${saved.id}`)
  assert.equal((await read())[0].done, true)
  await owner(e, 'DELETE', `notes/${saved.id}`)
  assert.deepEqual(await read(), [])
  for (let i = 0; i < 3; i++) await call(e, 'POST', '/api/notes', note)
  assert.equal((await call(e, 'POST', '/api/notes', note)).status, 429)
  assert.equal(cleanContact('a@b.co?bcc=x'), null)
  assert.equal(cleanContact('0033 6 12 34 56 78'), '+33612345678')
})

test('a stay booked long ahead is kept, and personal details go 90 days after it', async () => {
  const e = env()
  const far = { ...entry, from: '2027-12-01', to: '2027-12-03' }
  await call(e, 'POST', '/api/requests', far)
  const count = async () => (await e.DB.prepare('SELECT COUNT(*) AS n FROM stays WHERE from_day = ?').bind(far.from).first()).n
  await call(e, 'POST', '/api/requests', { ...other, from: '2027-11-10', to: '2027-11-12' }, null, Date.parse('2027-11-01T12:00:00Z'))
  assert.equal(await count(), 1)
  await call(e, 'POST', '/api/requests', { ...other, from: '2028-04-10', to: '2028-04-12' }, null, Date.parse('2028-04-01T12:00:00Z'))
  assert.equal(await count(), 0)
})

test('prices, dates, phones and words', () => {
  const suite = config.rooms.find((r) => r.id === 'grenade')
  // 2 × 1500 + 25 × 4 × 2 + 150 + 180 × 4
  assert.equal(priceOf(config, suite, 2, 4, ['transfer', 'dinner']).total, 4070)
  const nights = (from, to) => nightsOf(config, from, to, noon)
  assert.equal(nights('2026-12-26', '2026-12-27'), 1)
  assert.equal(nights('2026-12-25', '2026-12-27'), 0) // in the past
  assert.equal(nights('2026-12-28', '2026-12-28'), 0)
  assert.equal(nights('2027-01-01', '2027-01-30'), 0) // too long
  assert.equal(nights('2027-02-30', '2027-03-03'), 0) // no such day
  assert.equal(cleanPhone('06 12-34.56 78'), '+212612345678')
  assert.equal(cleanPhone('0033 6 12 34 56 78'), '+33612345678')
  assert.equal(cleanPhone('612345678'), null)
  const full = [{ room: 'a', from: '2027-01-04', to: '2027-01-07' }, { room: 'a', from: '2027-01-08', to: '2027-01-10' }]
  assert.equal(taken(full, 'a', '2027-01-07', '2027-01-08'), false)
  assert.equal(nextFree(config, full, 'a', '2027-01-05', 1, noon), '2027-01-07')
  assert.equal(nextFree(config, full, 'a', '2027-01-05', 3, noon), '2027-01-10')
  assert.equal(nextFree(config, [{ room: 'a', from: '2026-01-01', to: '2029-01-01' }], 'a', '2027-01-05', 1, noon), null)
  assert.deepEqual([1, 2, 3, 11].map((n) => nightCount(n, 'ar')), ['ليلة واحدة', 'ليلتان', '3 ليال', '11 ليلة'])
})

test('the settings are complete and every photo exists', () => {
  for (const r of config.rooms) {
    assert.ok(existsSync(new URL(`../public${r.photo}`, import.meta.url)), r.id)
    for (const l of ['fr', 'en', 'ar']) assert.ok(r.name[l] && r.bed[l] && r.line[l], r.id)
  }
  for (const l of ['en', 'ar']) {
    assert.deepEqual(Object.keys(strings[l]), Object.keys(strings.fr))
    // Every {placeholder} of the French text is there too.
    for (const [key, value] of Object.entries(strings.fr)) if (typeof value === 'string') assert.deepEqual(strings[l][key].match(/\{\w\}/g)?.sort(), value.match(/\{\w\}/g)?.sort(), `${l} ${key}`)
  }
})
