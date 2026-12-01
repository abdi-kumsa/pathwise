import { useState } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine, Legend, Cell,
} from 'recharts'

import { axisProps, gridProps, tooltipProps } from '../config/chartTheme'

/**
 * How each forecast is chosen, shown as evidence rather than a claim.
 *
 * Left: every candidate's backtest error at each horizon, as a share of the
 * "same as last year" error (100%). Below 100% beats the baseline. The method
 * the platform uses at that horizon is outlined. Right: how often the 90%
 * range held the actual value in years the model had not seen, before and
 * after calibration.
 *
 * Input: the /api/methodology/model-comparison payload.
 */
const NAME = {
  seasonal_naive: 'Last value', historical_mean: 'Series average', drift: 'Trend',
  damped_trend: 'Damped trend', pooled_ridge: 'Pooled regression', ensemble: 'Average of methods',
}
// Validated categorical slots, in a fixed order so a method keeps its colour.
const COLOR = {
  seasonal_naive: '#94a3b8', historical_mean: '#e87ba4', drift: '#2a78d6',
  damped_trend: '#1baf7a', pooled_ridge: '#eb6834', ensemble: '#6250d6',
}
const TARGET_NAME = {
  'M1.applications': 'Model 1 · applications',
  'M2.employment_demand': 'Model 2 · employment',
  'M2.vacancies': 'Model 2 · vacancies',
  'M2.skill_shortages': 'Model 2 · skill shortages',
}
const CAP = 2   // bars cut at 200% so one runaway method does not flatten the rest

export default function ModelEvidence({ comparison }) {
  const targets = comparison?.targets ?? []
  const [active, setActive] = useState(0)
  const t = targets[active]
  if (!t) return null

  const horizons = Object.keys(t.by_horizon)
  const errorRows = horizons.map(h => {
    const at = t.by_horizon[h]
    const naive = at.seasonal_naive?.rmse
    const row = { h: `${h} yr`, selected: t.selected_by_horizon[h] }
    t.candidates.forEach(c => {
      const r = at[c]?.rmse
      row[c] = r != null && naive ? Math.min(r / naive, CAP) : null
      row[`${c}_raw`] = r != null && naive ? r / naive : null
    })
    return row
  })
  const coverRows = horizons.map(h => {
    const sel = t.selected_by_horizon[h]
    const r = t.by_horizon[h][sel] ?? {}
    return {
      h: `${h} yr`, method: NAME[sel] ?? sel,
      before: r.coverage_uncalibrated != null ? r.coverage_uncalibrated * 100 : null,
      after: r.coverage != null ? r.coverage * 100 : null,
      scale: r.interval_scale,
    }
  })

  return (
    <div>
      <div className="me-tabs" role="tablist" aria-label="Forecast target">
        {targets.map((x, i) => (
          <button key={x.id} type="button" role="tab" aria-selected={i === active}
                  className={i === active ? 'on' : ''} onClick={() => setActive(i)}>
            {TARGET_NAME[x.id] ?? x.id}
          </button>
        ))}
      </div>

      <div className="me-grid">
        <div>
          <p className="me-title">Error against “same as last year” (100%)</p>
          <p className="me-sub">Below the line beats the baseline. The method in use at each horizon is outlined.</p>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={errorRows} margin={{ top: 8, right: 8, bottom: 0, left: -8 }} barCategoryGap="18%">
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="h" {...axisProps} />
              <YAxis {...axisProps} domain={[0, CAP]} allowDataOverflow
                     tickFormatter={v => `${Math.round(v * 100)}%`} width={48} />
              <Tooltip {...tooltipProps}
                       formatter={(v, n, p) => {
                         const raw = p.payload[`${p.dataKey}_raw`]
                         const used = p.payload.selected === p.dataKey ? ' · in use' : ''
                         return [`${Math.round((raw ?? v) * 100)}%${used}`, NAME[p.dataKey] ?? n]
                       }} />
              <ReferenceLine y={1} stroke="#0F172A" strokeDasharray="4 3" />
              <Legend iconType="circle" wrapperStyle={{ fontSize: 11.5 }} formatter={c => NAME[c] ?? c} />
              {t.candidates.map(c => (
                <Bar key={c} dataKey={c} fill={COLOR[c] ?? '#64748b'} radius={[2, 2, 0, 0]} isAnimationActive={false}>
                  {errorRows.map(r => (
                    <Cell key={r.h} stroke={r.selected === c ? '#0F172A' : 'none'} strokeWidth={r.selected === c ? 1.6 : 0} />
                  ))}
                </Bar>
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div>
          <p className="me-title">Does the 90% range hold the actual?</p>
          <p className="me-sub">Share of unseen years inside the range, before and after calibration</p>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={coverRows} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="h" {...axisProps} />
              <YAxis {...axisProps} domain={[0, 100]} tickFormatter={v => `${v}%`} width={48} />
              <Tooltip {...tooltipProps}
                       formatter={(v, n, p) => [`${Math.round(v)}%${n === 'After calibration' && p.payload.scale ? ` (range ×${p.payload.scale})` : ''}`, n]}
                       labelFormatter={(l, p) => `${l} ahead · ${p?.[0]?.payload?.method ?? ''}`} />
              <ReferenceLine y={90} stroke="#0F172A" strokeDasharray="4 3"
                             label={{ value: '90% target', position: 'insideTopLeft', fontSize: 10.5, fill: '#475569' }} />
              <Legend iconType="circle" wrapperStyle={{ fontSize: 11.5 }} />
              <Bar dataKey="before" name="Before calibration" fill="#cbd5e1" radius={[2, 2, 0, 0]} isAnimationActive={false} />
              <Bar dataKey="after" name="After calibration" fill="#1baf7a" radius={[2, 2, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <style>{`
        .me-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 14px; }
        .me-tabs button {
          border: 1px solid var(--border); background: #fff; border-radius: 999px; padding: 5px 12px;
          font-size: 12px; color: var(--navy); cursor: pointer;
        }
        .me-tabs button.on { background: var(--navy); border-color: var(--navy); color: #fff; }
        .me-grid { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); gap: 20px; }
        @media (max-width: 1000px) { .me-grid { grid-template-columns: 1fr; } }
        .me-title { font-size: 13px; font-weight: 600; color: var(--navy); }
        .me-sub { font-size: 11.5px; color: var(--text-secondary); margin: 2px 0 6px; }
      `}</style>
    </div>
  )
}
