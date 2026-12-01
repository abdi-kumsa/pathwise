import {
  LineChart, Line, BarChart, Bar, LabelList, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts'

import SectionHeader from '../../components/SectionHeader'
import LoadingSpinner from '../../components/LoadingSpinner'
import ErrorBanner from '../../components/ErrorBanner'
import DataNote from '../../components/DataNote'
import EmptyState from '../../components/EmptyState'
import EthiopiaRegionMap from '../../components/EthiopiaRegionMap'
import useFetch from '../../hooks/useFetch'
import { getFdiPipeline } from '../../api/roles'
import { SERIES, axisProps, gridProps, tooltipProps, fmtNum, fmtCompact, fmtPct, RADIUS_H } from '../../config/chartTheme'

/** Tile label: one decimal in the thousands ("11.7K") so neighbouring regions
 *  never collapse to the same figure; fmtCompact rounds 23,500 to "24K". */
const fmtJobs = v => {
  const n = Number(v || 0)
  if (Math.abs(n) >= 1e6) return fmtCompact(n)
  if (Math.abs(n) >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K'
  return String(Math.round(n))
}

/** Fallback when the API has no by_region block: total the park rows ourselves. */
function regionsFromRows(rows, latest) {
  const acc = {}
  for (const r of rows) {
    if (r.year !== latest || !r.region) continue
    const cur = acc[r.region] || { region: r.region, expected_employment: 0, parks: [] }
    cur.expected_employment += Number(r.expected_employment || 0)
    if (r.industrial_park && !cur.parks.includes(r.industrial_park)) cur.parks.push(r.industrial_park)
    acc[r.region] = cur
  }
  const total = Object.values(acc).reduce((s, r) => s + r.expected_employment, 0) || 1
  return Object.values(acc)
    .map(r => ({ ...r, park_count: r.parks.length, share_pct: Math.round(r.expected_employment / total * 1000) / 10 }))
    .sort((a, b) => b.expected_employment - a.expected_employment)
}

function RegionTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const r = payload[0].payload
  return (
    <div style={tooltipProps.contentStyle}>
      <div style={tooltipProps.labelStyle}>{r.region}</div>
      <div>Expected employment: <strong>{fmtNum(r.expected_employment)}</strong> ({fmtPct(r.share_pct, 1)} of the total)</div>
      <div style={{ color: '#64748B', marginTop: 2 }}>
        {r.park_count === 1 ? 'Park' : `${r.park_count} parks`}: {(r.parks || []).join(', ') || '—'}
      </div>
    </div>
  )
}

export default function FdiPipelinePage() {
  const { data, loading, error, refetch } = useFetch(getFdiPipeline)
  const rows = data?.rows ?? []
  const years = [...new Set(rows.map(r => r.year))].sort()
  const timeline = years.map(year => {
    const slice = rows.filter(r => r.year === year)
    return {
      year,
      expected_employment: slice.reduce((s, r) => s + Number(r.expected_employment || 0), 0),
      openings: slice.filter(r => r.opening_year).length,
    }
  })
  const latest = data?.latest_year ?? years[years.length - 1]
  const byRegion = data?.by_region?.length ? data.by_region : regionsFromRows(rows, latest)
  const total = data?.total_expected_employment ?? byRegion.reduce((s, r) => s + Number(r.expected_employment || 0), 0)
  const mapRegions = byRegion.map(r => ({
    name: r.region,
    value: r.expected_employment,
    detail: (r.parks || []).join(', '),
  }))

  return (
    <div>
      <SectionHeader
        title="Investment and industrial parks"
        subtitle="Parks, expected employment and opening years"
      />
      {error && <ErrorBanner message={error} onRetry={refetch} />}
      {loading && <LoadingSpinner message="Loading FDI pipeline…" height={280} />}
      {data && (
        <>
          <DataNote tone="simulated">
            Schematic dashboard regions, not a CSA administrative map. Opening years come from park_openings().
          </DataNote>
          {rows.length === 0 ? (
            <EmptyState title="No FDI rows" description="Industrial parks and expected employment are empty." />
          ) : (
            <>
          <div className="card-grid-2" style={{ marginTop: 16 }}>
            <div className="panel">
              <p className="panel-title">Expected employment by region · {latest}</p>
              <p className="panel-sub">
                Jobs expected from the industrial parks in each region, printed on the tile; {fmtNum(total)} in total across {byRegion.length} regions.
              </p>
              <EthiopiaRegionMap regions={mapRegions} valueLabel="jobs" showValues legend format={fmtJobs} />
            </div>
            <div className="panel" data-testid="fdi-region-bars">
              <p className="panel-title">Expected employment by region · {latest}</p>
              <p className="panel-sub">Largest first. Hover a bar for the parks behind the figure.</p>
              <ResponsiveContainer width="100%" height={Math.max(200, 34 * byRegion.length + 40)}>
                <BarChart data={byRegion} layout="vertical" margin={{ top: 4, right: 56, left: 8, bottom: 0 }}>
                  <CartesianGrid {...gridProps} horizontal={false} vertical />
                  <XAxis type="number" {...axisProps} tickFormatter={fmtCompact} />
                  <YAxis type="category" dataKey="region" {...axisProps} width={120} />
                  <Tooltip {...tooltipProps} content={<RegionTooltip />} />
                  <Bar dataKey="expected_employment" name="Expected employment" fill={SERIES[0]} radius={RADIUS_H} isAnimationActive={false}>
                    <LabelList dataKey="expected_employment" position="right" formatter={fmtNum} fontSize={11} fill="#0F172A" />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
          <div className="panel" style={{ marginTop: 16 }}>
            <p className="panel-title">Timeline</p>
            <p className="panel-sub">Expected employment across all parks, by year.</p>
            <ResponsiveContainer width="100%" height={260}>
              <LineChart data={timeline} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="year" {...axisProps} />
                <YAxis {...axisProps} tickFormatter={fmtNum} />
                <Tooltip {...tooltipProps} formatter={v => fmtNum(v)} />
                <Legend />
                <Line type="monotone" dataKey="expected_employment" name="Expected employment" stroke={SERIES[0]} strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="panel" style={{ marginTop: 16 }}>
            <p className="panel-title">Park opening years</p>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left' }}>Park</th>
                    <th>Region</th>
                    <th>Year</th>
                    <th>Expected employment</th>
                    <th>Opening year</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.filter(r => r.opening_year).map((r, i) => (
                    <tr key={`${r.industrial_park}-${r.year}-${i}`}>
                      <td style={{ textAlign: 'left' }}>{r.industrial_park}</td>
                      <td>{r.region}</td>
                      <td className="num">{r.year}</td>
                      <td className="num">{fmtNum(r.expected_employment)}</td>
                      <td>opening</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
            </>
          )}
        </>
      )}
      <style>{`
        .table-scroll th { text-align: right; padding: 8px 12px; font-size: 11px; color: var(--text-muted); border-bottom: 1px solid var(--border); }
        .table-scroll td { padding: 9px 12px; text-align: right; border-bottom: 1px solid #F4F6FA; }
        .table-scroll td.num { font-variant-numeric: tabular-nums; }
      `}</style>
    </div>
  )
}
