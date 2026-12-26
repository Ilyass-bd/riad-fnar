# Riad Fnar

Live: https://riad-fnar.ilyass-bd.workers.dev

A demo guesthouse in Marrakech. The guest chooses dates on a plan of the house, where the free rooms light up, sees the total price and sends a request. The owner confirms it from a calendar. French, English and Arabic, light and dark, made for phones first.

![Home page](screenshots/home.png)

![Owner area, with invented guests](screenshots/owner.png)

## How booking works

- A request blocks nothing. The nights close only when the owner confirms.
- The server refuses to confirm two stays in the same room on the same night, and works out the price itself.
- A room is free again on the departure day. For a taken room, the page offers the next free dates.
- After confirming, the owner gets a ready-written WhatsApp message in the guest's language.
- There is no online payment. Personal details are deleted 90 days after the stay.

## Messages

In "Write to us" the guest writes once, then chooses: send it on the site, where the owner reads it in the owner area, or open WhatsApp with the text ready. Messages are deleted after 180 days.

## Airbnb and Booking.com

Each room has a calendar address, `/api/calendar/<room>.ics`, to paste into "Import calendar" on those sites. It holds dates only, no names. It works in one direction: nights sold on those sites must be closed by hand in the owner area.

## Adapt it for a real client

Everything about the house is in `site.config.json`: name, contacts, times, tourist tax, extras, rooms and prices. Photos go in `public/photos/`. The plan of the house is laid out at `.plan` in `src/styles.css`. The tourist tax amount is a sample: ask the town hall for the real one.

## Run it

```
npm install
npm test
npm start
```

The owner area is at `/#/owner`. Locally its password comes from a `.dev.vars` file with `OWNER_KEY=...`, which is never committed.

## Put it online (free, Cloudflare)

```
npx wrangler d1 create riad-fnar
```

Copy the printed id into `wrangler.jsonc`, then:

```
npx wrangler d1 execute riad-fnar --remote --file=schema.sql
npm run deploy
npx wrangler secret put OWNER_KEY
```

## Built with

React, Vite, Cloudflare Workers and D1.

## Credits

Photos from Unsplash (free licence). They show several different real places; the house, its rooms and prices are invented. Fonts: El Messiri and Alexandria (SIL Open Font License).
