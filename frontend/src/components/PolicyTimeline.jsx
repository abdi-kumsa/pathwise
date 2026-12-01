import { useState } from 'react'
import { LineChart, Line, XAxis, YAxis, Tooltip, ReferenceLine, ResponsiveContainer } from 'recharts'

import { axisProps, tooltipProps, fmtNum, STATUS } from '../config/chartTheme'
import { ecLabel, ecFull, ecTick } from '../config/calendar'

/**
 * One card per dated policy: what it did, when (E.C. and G.C.), its source,
 * and each indicator before and after it, with the whole series drawn and the
 * policy year marked. Shared by the Ministry of Education and the Ministry of
 * Labour and Skills pages. Input: /api/{education|labour}/policy-timeline.
 */
const fmt = (v, unit) => (v == null ? '—' : unit === '%' ? `${fmtNum(v)}%` : unit === 'index' ? fmtNum(Math.round(v)) : fmtNum(Math.round(v)))

function Indicator({ ind, policyYear }) {
  const good = ind.change_pct == null ? null : (ind.change_pct >= 0) === (ind.better === 'up')
  return (
    <div className="pt-ind">
      <div className="pt-ind-head">
        <span>{ind.name}</span>
        {ind.change_pct != null && (
          <b style={{ color: good ? STATUS.good : STATUS.critical }}>
            {ind.change_pct > 0 ? '+' : ''}{ind.change_pct}%
          </b>
        )}
      </div>
      <div className="pt-ind-vals">
        <span>{ecLabel(ind.before_year)}: <b>{fmt(ind.before, ind.unit)}</b></span>
        <span>→</span>
        <span>{ecLabel(ind.after_year)}: <b>{fmt(ind.after, ind.unit)}</b></span>
      </div>
      <ResponsiveContainer width="100%" height={70}>
        <LineChart data={ind.series} margin={{ top: 6, right: 6, left: 6, bottom: 0 }}>
          <XAxis dataKey="year" {...axisProps} tick={{ fontSize: 9.5, fill: '#94A3B8' }} tickFormatter={ecTick} interval="preserveStartEnd" />
          <YAxis hide domain={['auto', 'auto']} />
          <Tooltip {...tooltipProps} labelFormatter={ecFull} formatter={v => [fmt(v, ind.unit), ind.name]} />
          <ReferenceLine x={policyYear} stroke="#eb6834" strokeDasharray="3 3" />
          <Line dataKey="value" stroke="#2a78d6" strokeWidth={2} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

export default function PolicyTimeline({ data }) {
  const items = [...(data?.items ?? [])].sort((a, b) => a.date.localeCompare(b.date))
  const [open, setOpen] = useState(items[0]?.id)
  if (!items.length) return null
  const current = items.find(i => i.id === open) ?? items[0]

  return (
    <div className="pt">
      <ol className="pt-line" aria-label="Policies in date order">
        {items.map(it => (
          <li key={it.id}>
            <button type="button" className={it.id === current.id ? 'on' : ''} onClick={() => setOpen(it.id)}>
              <span className="pt-date">{ecLabel(it.year)} · {it.date.slice(0, 4)}</span>
              <span className="pt-title">{it.title}</span>
            </button>
          </li>
        ))}
      </ol>
      <div className="panel pt-card">
        <p className="pt-when">Took effect {it_date(current)} · {ecFull(current.year)}</p>
        <p className="panel-title">{current.title}</p>
        <p className="panel-sub">{current.what} <a href={current.source} target="_blank" rel="noreferrer">Source</a></p>
        {current.indicators.length === 0 ? (
          <p className="panel-sub">No indicator for this policy in the tables yet.</p>
        ) : (
          <div className="pt-inds">
            {current.indicators.map(ind => <Indicator key={ind.name} ind={ind} policyYear={current.year} />)}
          </div>
        )}
      </div>
      {data.caveat && <p className="pt-caveat">{data.caveat}</p>}
      <style>{`
        .pt { display: grid; grid-template-columns: minmax(220px, 300px) minmax(0, 1fr); gap: 16px; margin-top: 16px; align-items: start; }
        @media (max-width: 900px) { .pt { grid-template-columns: 1fr; } }
        .pt-line { list-style: none; margin: 0; padding: 0 0 0 10px; border-left: 2px solid var(--border); display: grid; gap: 6px; }
        .pt-line button { text-align: left; width: 100%; background: none; border: 1px solid transparent; border-radius: 8px; padding: 8px 10px; cursor: pointer; position: relative; }
        .pt-line button::before { content: ''; position: absolute; left: -17px; top: 14px; width: 10px; height: 10px; border-radius: 50%; background: #CBD5E1; }
        .pt-line button.on { background: #fff; border-color: var(--border); box-shadow: 0 2px 8px rgba(15,23,42,.06); }
        .pt-line button.on::before { background: #eb6834; }
        .pt-date { display: block; font-size: 11px; color: var(--text-secondary); font-weight: 600; }
        .pt-title { display: block; font-size: 12.5px; color: var(--navy); margin-top: 2px; line-height: 1.35; }
        .pt-when { font-size: 11.5px; color: #eb6834; font-weight: 600; margin-bottom: 2px; }
        .pt-inds { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px; margin-top: 8px; }
        .pt-ind { border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px; }
        .pt-ind-head { display: flex; justify-content: space-between; font-size: 12.5px; color: var(--navy); }
        .pt-ind-vals { display: flex; gap: 8px; font-size: 12px; color: var(--text-secondary); margin: 4px 0; flex-wrap: wrap; }
        .pt-ind-vals b { color: var(--navy); }
        .pt-caveat { grid-column: 1 / -1; font-size: 11.5px; color: var(--text-secondary); }
      `}</style>
    </div>
  )
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
function it_date(it) {
  const [y, m] = it.date.split('-')
  return `${MONTHS[Number(m) - 1]} ${y}`
}
