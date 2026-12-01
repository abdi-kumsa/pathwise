import { useState } from 'react'
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts'

import SectionHeader from '../../components/SectionHeader'
import LoadingSpinner from '../../components/LoadingSpinner'
import ErrorBanner from '../../components/ErrorBanner'
import DataNote from '../../components/DataNote'
import EmptyState from '../../components/EmptyState'
import DataTable from '../../components/DataTable'
import useFetch from '../../hooks/useFetch'
import { getGraduateOutcomes } from '../../api/roles'
import { SERIES, axisProps, gridProps, tooltipProps, RADIUS_H, fmtNum, fmtPct } from '../../config/chartTheme'

const etbMonth = v => (v == null ? '—' : `${fmtNum(v)} ETB`)
const months = v => (v == null ? '—' : `${Number(v).toFixed(1)} mo`)

const PROGRAMME_COLUMNS = [
  { key: 'program', label: 'Programme', render: r => (
    <span>{r.program}<span className="go-field">{r.field}</span></span>) },
  { key: 'employment_rate_pct', label: 'Employed', align: 'right', render: r => fmtPct(r.employment_rate_pct, 0) },
  { key: 'employment_6mo_pct', label: 'Within 6 months', align: 'right', render: r => fmtPct(r.employment_6mo_pct, 0) },
  { key: 'median_pay_etb_month', label: 'Pay / month', align: 'right', render: r => etbMonth(r.median_pay_etb_month) },
  { key: 'months_to_first_job', label: 'To first job', align: 'right', title: 'Estimated median months from graduation to first job',
    render: r => months(r.months_to_first_job) },
  { key: 'students_on_roll', label: 'On roll', align: 'right', render: r => fmtNum(r.students_on_roll) },
]

const FIELD_COLUMNS = [
  { key: 'field', label: 'Field' },
  { key: 'programmes', label: 'Programmes', align: 'right' },
  { key: 'employment_rate_pct', label: 'Employed', align: 'right', render: r => fmtPct(r.employment_rate_pct, 0) },
  { key: 'employment_6mo_pct', label: 'Within 6 months', align: 'right', render: r => fmtPct(r.employment_6mo_pct, 0) },
  { key: 'median_pay_etb_month', label: 'Pay / month', align: 'right', render: r => etbMonth(r.median_pay_etb_month) },
  { key: 'months_to_first_job', label: 'To first job', align: 'right', title: 'Estimated median months from graduation to first job',
    render: r => months(r.months_to_first_job) },
  { key: 'students_on_roll', label: 'On roll', align: 'right', render: r => fmtNum(r.students_on_roll) },
]

export default function GraduateOutcomesPage() {
  const [view, setView] = useState('programme')
  const { data, loading, error, refetch } = useFetch(getGraduateOutcomes)
  const rows = data?.rows ?? []
  const cohort = data?.cohort ?? []
  const years = [...new Set(rows.map(r => r.year))].sort()
  const employment = years.map(year => {
    const slice = rows.filter(r => r.year === year)
    const mean = slice.length
      ? slice.reduce((s, r) => s + Number(r.graduate_employment_rate_pct || 0), 0) / slice.length
      : 0
    const earn = slice.length
      ? slice.reduce((s, r) => s + Number(r.median_earnings_etb || 0), 0) / slice.length
      : 0
    return { year, employment: mean, earnings: earn }
  })
  const latestCohortYear = [...new Set(cohort.map(r => r.year))].sort().at(-1)
  const timeToGrad = cohort
    .filter(r => r.year === latestCohortYear)
    .map(r => ({
      program: r.program,
      years: Number(r.time_to_graduation_years || 0),
    }))
  const timeToEmployment = data?.time_to_employment ?? []

  // By department (latest year) and by field over the years.
  const byProgramme = data?.by_programme ?? []
  const byField = data?.by_field ?? []
  const fields = data?.fields ?? []
  const fieldYears = data?.employment_by_field_years ?? []
  const deptYear = data?.by_department_year
  const fieldValues = fieldYears.flatMap(r => fields.map(f => r[f]).filter(v => v != null))
  const facetLo = fieldValues.length ? Math.max(0, Math.floor(Math.min(...fieldValues) / 10) * 10) : 0
  const facetHi = fieldValues.length ? Math.min(100, Math.ceil(Math.max(...fieldValues) / 10) * 10) : 100
  const latestField = fieldYears[fieldYears.length - 1] ?? {}

  return (
    <div>
      <SectionHeader
        title="Where graduates end up"
        subtitle="Employment, earnings and time-to-graduation for prior cohorts, by department — not fit classification"
      />
      {error && <ErrorBanner message={error} onRetry={refetch} />}
      {loading && <LoadingSpinner message="Loading outcomes…" height={280} />}
      {data && (
        <>
          <DataNote tone="simulated">
            Fit classification is not plotted here. Employment and earnings are lagged field outcomes (M1.C7). Time-to-graduation stays labelled as graduation. Time-to-employment is the six-month employment share — not graduation years.
          </DataNote>
          {rows.length === 0 && (
            <EmptyState title="No outcome rows" description="Graduate tracking is empty for this institution." />
          )}

          {byProgramme.length > 0 && (
            <div className="panel" style={{ marginTop: 16 }} data-testid="outcomes-by-department">
              <p className="panel-title">By department{deptYear ? ` · ${deptYear}` : ''}</p>
              <p className="panel-sub">
                Graduate employment rate and the share employed within six months, per programme, best first.
              </p>
              <ResponsiveContainer width="100%" height={Math.max(240, byProgramme.length * 30 + 48)}>
                <BarChart data={byProgramme} layout="vertical" margin={{ top: 4, right: 32, left: 8, bottom: 0 }}>
                  <CartesianGrid {...gridProps} horizontal={false} vertical />
                  <XAxis type="number" {...axisProps} domain={[0, 100]} tickFormatter={v => `${v}%`} />
                  <YAxis type="category" dataKey="program" {...axisProps} width={164}
                         tick={{ fontSize: 10, fill: '#64748B' }} />
                  <Tooltip {...tooltipProps} formatter={(v, n) => [fmtPct(v, 1), n]} />
                  <Legend wrapperStyle={{ fontSize: 11.5 }} />
                  <Bar isAnimationActive={false} dataKey="employment_rate_pct" name="Employment rate"
                       fill={SERIES[0]} radius={RADIUS_H} barSize={9} />
                  <Bar isAnimationActive={false} dataKey="employment_6mo_pct" name="Employed within 6 months"
                       fill={SERIES[1]} radius={RADIUS_H} barSize={9} />
                </BarChart>
              </ResponsiveContainer>

              <div className="go-head">
                <p className="go-sub">
                  {view === 'programme'
                    ? `${byProgramme.length} programmes with pay per month and estimated months to first job.`
                    : `${byField.length} fields, weighted by students on roll.`}
                </p>
                <div className="go-toggle" role="group" aria-label="Group outcomes by">
                  <button type="button" className={view === 'programme' ? 'active' : ''}
                          onClick={() => setView('programme')}>Department</button>
                  <button type="button" className={view === 'field' ? 'active' : ''}
                          onClick={() => setView('field')}>Field</button>
                </div>
              </div>
              {view === 'programme' ? (
                <DataTable
                  columns={PROGRAMME_COLUMNS}
                  rows={byProgramme}
                  rowKey="program"
                  defaultSort={{ key: 'employment_rate_pct', dir: 'desc' }}
                  emptyText="No programmes in the latest year"
                />
              ) : (
                <DataTable
                  columns={FIELD_COLUMNS}
                  rows={byField}
                  rowKey="field"
                  defaultSort={{ key: 'employment_rate_pct', dir: 'desc' }}
                  emptyText="No fields in the latest year"
                />
              )}
              {data.months_to_first_job_note && <p className="go-estimate">{data.months_to_first_job_note}</p>}
            </div>
          )}

          {fields.length > 0 && fieldYears.length > 0 && (
            <div className="panel" style={{ marginTop: 16 }} data-testid="employment-by-field-years">
              <p className="panel-title">Employment by field over the years</p>
              <p className="panel-sub">
                Graduate employment rate per field, one small chart each on a shared {facetLo}–{facetHi}% scale, so
                the fields can be read side by side.
              </p>
              <div className="go-facets">
                {fields.map(f => (
                  <div key={f} className="go-facet">
                    <div className="go-facet-head">
                      <span>{f}</span>
                      <strong>{fmtPct(latestField[f], 0)}</strong>
                    </div>
                    <ResponsiveContainer width="100%" height={110}>
                      <LineChart data={fieldYears} margin={{ top: 4, right: 6, left: 0, bottom: 0 }}>
                        <CartesianGrid {...gridProps} />
                        <XAxis dataKey="year" {...axisProps} interval="preserveStartEnd"
                               tick={{ fontSize: 9, fill: '#94A3B8' }} />
                        <YAxis {...axisProps} domain={[facetLo, facetHi]} tickFormatter={v => `${v}%`} width={36}
                               tick={{ fontSize: 9, fill: '#94A3B8' }} />
                        <Tooltip {...tooltipProps} formatter={v => [fmtPct(v, 1), f]} />
                        <Line isAnimationActive={false} type="monotone" dataKey={f} stroke={SERIES[0]}
                              strokeWidth={2} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                ))}
              </div>
            </div>
          )}

          {rows.length > 0 && (
            <div className="card-grid-2" style={{ marginTop: 16 }}>
              <div className="panel">
                <p className="panel-title">Employment rate</p>
                <p className="panel-sub">Mean across fields by year</p>
                <ResponsiveContainer width="100%" height={260}>
                  <LineChart data={employment} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid {...gridProps} />
                    <XAxis dataKey="year" {...axisProps} />
                    <YAxis {...axisProps} tickFormatter={v => `${v}%`} />
                    <Tooltip {...tooltipProps} formatter={v => fmtPct(v, 1)} />
                    <Line type="monotone" dataKey="employment" name="Employment" stroke={SERIES[0]} strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <div className="panel">
                <p className="panel-title">Median earnings (ETB)</p>
                <p className="panel-sub">Median graduate earnings by year</p>
                <ResponsiveContainer width="100%" height={260}>
                  <LineChart data={employment} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid {...gridProps} />
                    <XAxis dataKey="year" {...axisProps} />
                    <YAxis {...axisProps} tickFormatter={fmtNum} />
                    <Tooltip {...tooltipProps} />
                    <Line type="monotone" dataKey="earnings" name="Median earnings" stroke={SERIES[1]} strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
          {timeToEmployment.length > 0 && (
            <div className="panel" style={{ marginTop: 16 }} data-testid="time-to-employment">
              <p className="panel-title">Time to employment</p>
              <p className="panel-sub">{data.time_to_employment_note || 'Share employed within six months. Not time-to-graduation.'}</p>
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={timeToEmployment} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="year" {...axisProps} />
                  <YAxis {...axisProps} tickFormatter={v => `${v}%`} />
                  <Tooltip {...tooltipProps} formatter={v => fmtPct(v, 1)} />
                  <Line type="monotone" dataKey="employed_within_6mo_pct" name="Employed ≤ 6 months" stroke={SERIES[0]} strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
          {timeToGrad.length > 0 && (
            <div className="panel" style={{ marginTop: 16 }}>
              <p className="panel-title">Time to graduation · {latestCohortYear}</p>
              <p className="panel-sub">Years to graduation from the cohort table — not employment.</p>
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={timeToGrad} layout="vertical" margin={{ left: 8, right: 12 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis type="number" {...axisProps} />
                  <YAxis type="category" dataKey="program" width={140} {...axisProps} />
                  <Tooltip {...tooltipProps} />
                  <Legend />
                  <Bar dataKey="years" name="Years to graduation" fill={SERIES[2]} radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </>
      )}

      <style>{`
        .go-field { display: block; font-size: 10.5px; color: var(--text-muted); margin-top: 1px; }
        .go-head {
          display: flex; align-items: center; justify-content: space-between; gap: 12px;
          flex-wrap: wrap; margin: 14px 0 8px;
        }
        .go-sub { font-size: 12.5px; color: var(--text-secondary); margin: 0; }
        .go-toggle { display: flex; gap: 6px; }
        .go-toggle button {
          border: 1px solid var(--border); background: var(--white); border-radius: 999px;
          padding: 6px 12px; font-size: 12px; color: var(--text-secondary); cursor: pointer; font-family: inherit;
        }
        .go-toggle button:hover { border-color: var(--blue); }
        .go-toggle button.active { background: var(--navy); border-color: var(--navy); color: #fff; font-weight: 500; }
        .go-estimate { font-size: 11.5px; color: var(--text-muted); margin: 10px 0 0; line-height: 1.45; }
        .go-facets {
          display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 14px 18px; margin-top: 8px;
        }
        .go-facet-head {
          display: flex; justify-content: space-between; align-items: baseline; gap: 8px;
          font-size: 11.5px; color: var(--text-secondary); margin-bottom: 2px;
        }
        .go-facet-head strong { color: var(--navy); font-size: 12.5px; }
      `}</style>
    </div>
  )
}
