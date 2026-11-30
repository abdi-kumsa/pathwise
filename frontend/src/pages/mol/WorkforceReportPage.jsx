import { useState } from 'react'
import {
  BarChart, Bar, ComposedChart, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell,
} from 'recharts'

import SectionHeader from '../../components/SectionHeader'
import LoadingSpinner from '../../components/LoadingSpinner'
import ErrorBanner from '../../components/ErrorBanner'
import DataNote from '../../components/DataNote'
import ForecastAccuracyNote from '../../components/ForecastAccuracyNote'
import EmptyState from '../../components/EmptyState'
import useFetch from '../../hooks/useFetch'
import { getWorkforceReport, downloadWorkforceReport } from '../../api/roles'
import { fmtNum, fmtCompact, axisProps, gridProps, tooltipProps } from '../../config/chartTheme'

export default function WorkforceReportPage() {
  const { data, loading, error, refetch } = useFetch(getWorkforceReport)
  const [busy, setBusy] = useState(null)
  const [dlError, setDlError] = useState(null)
  const breakdowns = data?.breakdowns || {}
  const hasRows = Object.values(breakdowns).some(rows => (rows || []).length > 0)
  // One forecast year, so a sector is not listed once per year.
  const firstPeriod = Math.min(...(breakdowns.sector || []).map(r => r.period).filter(Boolean))
  const atFirst = (rows) => (rows || []).filter(r => r.period === firstPeriod)
  const recommendations = [...atFirst(breakdowns.sector)]
    .sort((a, b) => Number(b.vacancies || 0) - Number(a.vacancies || 0))
    .slice(0, 5)
  const sectorChart = [...atFirst(breakdowns.sector)]
    .filter(r => r.vacancies != null)
    .sort((a, b) => b.vacancies - a.vacancies)
    .map(r => ({ name: r.sector, value: Math.round(r.vacancies), range: [Math.round(r.vacancies_low ?? r.vacancies), Math.round(r.vacancies_high ?? r.vacancies)] }))
  const skillChart = [...atFirst(breakdowns.skill)]
    .filter(r => r.skill_shortages != null)
    .sort((a, b) => b.skill_shortages - a.skill_shortages)
    .map(r => ({ name: r.field, value: r.skill_shortages }))
  const regionChart = [...atFirst(breakdowns.region)]
    .filter(r => r.vacancies != null)
    .sort((a, b) => b.vacancies - a.vacancies)
    .map(r => ({ name: r.region, value: Math.round(r.vacancies) }))

  async function download(format) {
    setBusy(format)
    setDlError(null)
    try {
      await downloadWorkforceReport(format)
    } catch (err) {
      setDlError(err.message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div>
      <SectionHeader
        title="Workforce planning report"
        subtitle="Exportable recommendations by sector, occupation, skill and region"
      />
      {error && <ErrorBanner message={error} onRetry={refetch} />}
      {dlError && <ErrorBanner message={dlError} />}
      {loading && <LoadingSpinner message="Building report…" height={280} />}
      {data && (
        <>
          <DataNote tone="simulated">
            {data.note} Downloads are recorded in the audit log.{data.official_forecast ? '' : ' Not an official forecast.'}
          </DataNote>
          <ForecastAccuracyNote />
          <div className="panel" style={{ marginTop: 16 }} data-testid="report-summary">
            <p className="panel-title">Workforce planning report</p>
            <p className="panel-sub">As of {data.as_of ?? '—'} · horizon {data.horizon ?? '—'} years</p>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 8 }}>
              Simulated Ethiopian structure. Not an official forecast or a ministry circular.
            </p>
            {recommendations.length > 0 && (
              <ol style={{ margin: '10px 0 0 18px', fontSize: 13 }}>
                {recommendations.map((r, i) => (
                  <li key={i}>
                    Prioritise {r.sector || r.occupation || r.region || 'this slice'}
                    {r.vacancies != null ? ` · about ${fmtNum(Math.round(r.vacancies))} graduate-entry openings in ${r.period}` : ''}
                  </li>
                ))}
              </ol>
            )}
          </div>
          {Object.keys(breakdowns).length === 0 || !hasRows ? (
            <EmptyState title="No report rows" description="Sector, occupation, skill and region breakdowns are empty." />
          ) : null}
          <div style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
            {['csv', 'xlsx', 'pdf'].map(fmt => (
              <button key={fmt} type="button" className="export-btn" disabled={!!busy} onClick={() => download(fmt)}>
                {busy === fmt ? `Exporting ${fmt}…` : `Download ${fmt.toUpperCase()}`}
              </button>
            ))}
          </div>
          {sectorChart.length > 0 && (
            <div className="wf-charts">
              <div className="panel">
                <p className="panel-title">Graduate-entry openings by sector, {firstPeriod}</p>
                <p className="panel-sub">Model 2 forecast; the thin line is the 90% range</p>
                <ResponsiveContainer width="100%" height={Math.max(240, sectorChart.length * 26 + 30)}>
                  <ComposedChart data={sectorChart} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 0 }}>
                    <CartesianGrid {...gridProps} horizontal={false} vertical />
                    <XAxis type="number" {...axisProps} tickFormatter={fmtCompact} />
                    <YAxis type="category" dataKey="name" {...axisProps} width={150} interval={0} />
                    <Tooltip {...tooltipProps} formatter={(v, n) => (Array.isArray(v) ? [`${fmtNum(v[0])} – ${fmtNum(v[1])}`, '90% range'] : [fmtNum(v), 'Openings'])} />
                    <Bar dataKey="range" fill="none" stroke="#94a3b8" barSize={2} isAnimationActive={false} />
                    <Bar dataKey="value" fill="#2a78d6" barSize={12} radius={[0, 3, 3, 0]} isAnimationActive={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
              <div className="panel">
                <p className="panel-title">Skill shortage by field, {firstPeriod}</p>
                <p className="panel-sub">Index 0–1; higher means employers find the skills harder to get</p>
                <ResponsiveContainer width="100%" height={Math.max(240, skillChart.length * 28 + 30)}>
                  <BarChart data={skillChart} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 0 }}>
                    <CartesianGrid {...gridProps} horizontal={false} vertical />
                    <XAxis type="number" domain={[0, 1]} {...axisProps} />
                    <YAxis type="category" dataKey="name" {...axisProps} width={170} interval={0} />
                    <Tooltip {...tooltipProps} formatter={v => [Number(v).toFixed(2), 'Shortage index']} />
                    <Bar dataKey="value" barSize={12} radius={[0, 3, 3, 0]} isAnimationActive={false}>
                      {skillChart.map(r => <Cell key={r.name} fill={r.value >= 0.6 ? '#e34948' : r.value >= 0.45 ? '#eda100' : '#1baf7a'} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="panel wf-wide">
                <p className="panel-title">Graduate-entry openings by region, {firstPeriod}</p>
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={regionChart} margin={{ top: 4, right: 8, left: -8, bottom: 0 }}>
                    <CartesianGrid {...gridProps} />
                    <XAxis dataKey="name" {...axisProps} interval={0} angle={-25} textAnchor="end" height={64} />
                    <YAxis {...axisProps} tickFormatter={fmtCompact} />
                    <Tooltip {...tooltipProps} formatter={v => [fmtNum(v), 'Openings']} />
                    <Bar dataKey="value" fill="#1baf7a" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {hasRows ? Object.entries(breakdowns).map(([kind, rows]) => (
            <div key={kind} className="panel" style={{ marginTop: 16 }}>
              <p className="panel-title">By {kind}</p>
              <p className="panel-sub">{(rows || []).length} rows · preview</p>
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left' }}>Key</th>
                      <th>Period</th>
                      <th>Employment demand</th>
                      <th>Vacancies</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(rows || []).slice(0, 12).map((r, i) => (
                      <tr key={i}>
                        <td style={{ textAlign: 'left' }}>{r.sector || r.occupation || r.region || r.field || '—'}</td>
                        <td className="num">{r.period || r.year || '—'}</td>
                        <td className="num">{fmtNum(r.employment_demand)}</td>
                        <td className="num">{fmtNum(r.vacancies ?? r.skill_shortages)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )) : null}
        </>
      )}
      <style>{`
        .export-btn {
          border: 1px solid var(--border); background: var(--white); color: var(--navy);
          padding: 8px 14px; border-radius: 8px; font-weight: 600; cursor: pointer; font-family: inherit;
        }
        .export-btn:disabled { opacity: .6; cursor: default; }
        .wf-charts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; margin-top: 16px; }
        .wf-wide { grid-column: 1 / -1; }
        @media (max-width: 1000px) { .wf-charts { grid-template-columns: 1fr; } }
        .table-scroll th { text-align: right; padding: 8px 12px; font-size: 11px; color: var(--text-muted); border-bottom: 1px solid var(--border); }
        .table-scroll td { padding: 8px 12px; text-align: right; border-bottom: 1px solid #F4F6FA; }
        .table-scroll td.num { font-variant-numeric: tabular-nums; }
      `}</style>
    </div>
  )
}
