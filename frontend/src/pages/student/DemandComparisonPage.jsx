import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell,
} from 'recharts'

import SectionHeader from '../../components/SectionHeader'
import LoadingSpinner from '../../components/LoadingSpinner'
import ErrorBanner from '../../components/ErrorBanner'
import DataNote from '../../components/DataNote'
import ForecastAccuracyNote from '../../components/ForecastAccuracyNote'
import EmptyState from '../../components/EmptyState'
import DataTable, { StatusWord } from '../../components/DataTable'
import { GAP_STATUS_COLOR } from '../../components/GapTable'
import useFetch from '../../hooks/useFetch'
import { getDemandComparison } from '../../api/student'
import { SERIES, SERIES_ALL_PAIRS, STATUS, axisProps, gridProps, tooltipProps, fmtNum, fmtPct } from '../../config/chartTheme'
import { ecLabel } from '../../config/calendar'

/** Severity is the quartile of |demand − supply| across fields (Q4 = largest gaps). */
const SEVERITY_Q_COLOR = { 4: STATUS.critical, 3: STATUS.serious, 2: STATUS.warning, 1: STATUS.good }
const SEVERITY_Q_LABEL = { 4: 'Q4 largest gaps', 3: 'Q3', 2: 'Q2', 1: 'Q1 smallest gaps' }

function ShortageTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const r = payload[0].payload
  return (
    <div style={tooltipProps.contentStyle}>
      <div style={tooltipProps.labelStyle}>{r.field}</div>
      <div>Unfilled demand: <b>{fmtNum(Math.round(r.unfilled_demand))}</b> a year</div>
      <div>Labour demand {fmtNum(Math.round(r.labour_demand))} · expected graduates {fmtNum(Math.round(r.expected_graduates))}</div>
      <div>Coverage: <b>{r.coverage_pct != null ? fmtPct(r.coverage_pct, 0) : '—'}</b> of demand · severity Q{r.severity}</div>
    </div>
  )
}

export default function DemandComparisonPage() {
  const { data, loading, error, refetch } = useFetch(getDemandComparison)
  const rows = data?.rows ?? []
  const short = data?.shortages ?? []

  return (
    <div>
      <SectionHeader
        title="Students vs jobs, by field"
        subtitle="Where popularity and employment opportunity diverge, and which fields are short of graduates"
      />
      {error && <ErrorBanner message={error} onRetry={refetch} />}
      {loading && <LoadingSpinner message="Loading comparison…" height={280} />}
      {data && (
        <>
          <DataNote tone="simulated">{data.note}</DataNote>
          <ForecastAccuracyNote />
          <div className="panel" style={{ marginTop: 16 }}>
            <p className="panel-title">Student demand and labour demand by field</p>
            <p className="panel-sub">Both are headcounts, so they share one scale</p>
            <ResponsiveContainer width="100%" height={360}>
              <BarChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 48 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="field" interval={0} angle={-28} textAnchor="end" height={70} {...axisProps} />
                <YAxis {...axisProps} tickFormatter={fmtNum} />
                <Tooltip {...tooltipProps} />
                <Bar dataKey="student_demand" name="Student demand" fill={SERIES_ALL_PAIRS[0]} radius={[4, 4, 0, 0]} />
                <Bar dataKey="labour_demand" name="Labour demand" fill={SERIES_ALL_PAIRS[1]} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="panel" style={{ marginTop: 16 }}>
            <p className="panel-title">Divergence (student − labour)</p>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 48 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="field" interval={0} angle={-28} textAnchor="end" height={70} {...axisProps} />
                <YAxis {...axisProps} tickFormatter={fmtNum} />
                <Tooltip {...tooltipProps} />
                <Bar dataKey="divergence" name="Divergence">
                  {rows.map((r) => (
                    <Cell key={r.field} fill={r.is_own_field ? SERIES[2] : SERIES[0]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="panel" style={{ marginTop: 16 }} data-testid="shortage-panel">
            <p className="panel-title">Fields short of graduates</p>
            <p className="panel-sub">
              Openings a year that the field&apos;s expected graduates will not fill (labour demand − expected graduates),
              {data.period ? ` ${ecLabel(data.period)}.` : '.'} {data.shortage_rule_text}
              {' '}Bars are coloured by severity, the quartile of the gap across all fields. Simulated estimate.
            </p>
            {short.length === 0 ? (
              <EmptyState title="No field is short of graduates" description={data.shortage_rule_text} />
            ) : (
              <>
                <div className="dc-key">
                  {[4, 3, 2, 1].map(q => (
                    <span key={q}><i style={{ background: SEVERITY_Q_COLOR[q] }} />{SEVERITY_Q_LABEL[q]}</span>
                  ))}
                </div>
                <ResponsiveContainer width="100%" height={Math.max(180, 44 * short.length + 40)}>
                  <BarChart data={short} layout="vertical" margin={{ top: 8, right: 24, left: 8, bottom: 8 }}>
                    <CartesianGrid {...gridProps} />
                    <XAxis type="number" {...axisProps} tickFormatter={fmtNum} />
                    <YAxis type="category" dataKey="field" width={200} {...axisProps} />
                    <Tooltip content={<ShortageTooltip />} cursor={tooltipProps.cursor} />
                    <Bar dataKey="unfilled_demand" name="Unfilled demand" radius={[0, 4, 4, 0]}>
                      {short.map(r => (
                        <Cell key={r.field} fill={SEVERITY_Q_COLOR[r.severity] ?? STATUS.warning} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
                <ul className="dc-readings">
                  {short.map(r => (
                    <li key={r.field} data-testid="shortage-reading">
                      {r.reading}{r.is_own_field ? ' (your field)' : ''}.
                    </li>
                  ))}
                </ul>
                <DataTable
                  rowKey="field"
                  rows={short}
                  searchable={false}
                  columns={[
                    { key: 'field', label: 'Field', render: r => <b>{r.field}</b> },
                    { key: 'unfilled_demand', label: 'Unfilled demand / year', align: 'right', render: r => fmtNum(Math.round(r.unfilled_demand)) },
                    { key: 'labour_demand', label: 'Labour demand', align: 'right', render: r => fmtNum(Math.round(r.labour_demand)) },
                    { key: 'expected_graduates', label: 'Expected graduates', align: 'right', render: r => fmtNum(Math.round(r.expected_graduates)) },
                    { key: 'coverage_pct', label: 'Coverage', align: 'right', title: 'Expected graduates as a share of labour demand',
                      render: r => (r.coverage_pct != null ? fmtPct(r.coverage_pct, 0) : '—') },
                    { key: 'status', label: 'Status', render: r => <StatusWord status={r.status} color={GAP_STATUS_COLOR[r.status] ?? STATUS.warning} /> },
                    { key: 'severity', label: 'Severity', align: 'right', render: r => `Q${r.severity}` },
                  ]}
                />
              </>
            )}
          </div>
          <style>{`
            .dc-key { display: flex; flex-wrap: wrap; gap: 14px; font-size: 11.5px; color: var(--text-secondary); margin: 0 0 8px; }
            .dc-key i { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-right: 5px; }
            .dc-readings { margin: 6px 0 14px; padding-left: 18px; font-size: 13px; color: var(--navy); }
            .dc-readings li { margin: 2px 0; }
          `}</style>
        </>
      )}
    </div>
  )
}
