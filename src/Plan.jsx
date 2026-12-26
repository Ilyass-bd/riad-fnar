import config from '../site.config.json'
import { guestCount, money } from './i18n.js'

/** The house seen from above. A room lights up when it is free on the chosen dates. */
export default function Plan({ t, lang, state, open }) {
  return (
    <div className="plan" role="group" aria-label={t.plan}>
      {config.rooms.map((r) => {
        const now = state(r)
        return (
          <button key={r.id} className={`cell ${r.id} ${now}`} onClick={() => open(r)}>
            <strong>{r.name[lang]}</strong>
            <span>{now === 'lit' ? <bdi>{money(r.price, lang)}</bdi> : now === 'wait' ? '…' : now === 'small' ? t.upTo.replace('{g}', guestCount(r.guests, lang)) : t.dark}</span>
            {now === 'lit' && <span className="hidden">{t.lit}</span>}
          </button>
        )
      })}
      <div className="cell entrance"><span>{t.entrance}</span></div>
      <svg className="patio" viewBox="0 0 200 234" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
        <defs>
          <pattern id="tiles" width="25" height="25" patternUnits="userSpaceOnUse">
            <path d="M12.500 2l3.100 7.400 7.400 3.100-7.400 3.100-3.100 7.400-3.100-7.400L2 12.500l7.400-3.100z" className="star" />
            <path d="M0-4l4 4-4 4-4-4zM25-4l4 4-4 4-4-4zM0 21l4 4-4 4-4-4zM25 21l4 4-4 4-4-4z" className="dot" />
          </pattern>
        </defs>
        <rect width="200" height="234" className="floor" /><rect width="200" height="234" fill="url(#tiles)" />
        <g transform="translate(0 17)">
        <path className="rim" d="M58 58h28l14-14 14 14h28v28l14 14-14 14v28h-28l-14 14-14-14H58v-28l-14-14 14-14z" />
        <path className="water" d="M65 65h24l11-11 11 11h24v24l11 11-11 11v24h-24l-11 11-11-11H65v-24l-11-11 11-11z" />
        <path className="ripple" d="M82 92q9-6 18 0t18 0M82 106q9-6 18 0t18 0" />
        </g>
        {[[30, 32], [170, 32], [30, 202], [170, 202]].map(([x, y]) => (
          <g key={`${x}${y}`} transform={`translate(${x} ${y})`} className="tree">
            <circle r="17" /><path d="M0-15V15M-15 0H15M-10.500-10.500l21 21M10.500-10.500l-21 21" />
          </g>
        ))}
      </svg>
    </div>
  )
}
