import {
  BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts'

import SectionHeader from '../../components/SectionHeader'
import LoadingSpinner from '../../components/LoadingSpinner'
import ErrorBanner from '../../components/ErrorBanner'
import DataNote from '../../components/DataNote'
import EmptyState from '../../components/EmptyState'
import KPICard from '../../components/KPICard'
import DataTable from '../../components/DataTable'
import useFetch from '../../hooks/useFetch'
import { getFormalInformal } from '../../api/roles'
import { SERIES, axisProps, gridProps, tooltipProps, RADIUS_V, stackGap, fmtPct, fmtNum, fmtCompact } from '../../config/chartTheme'
import { ecLabel } from '../../config/calendar'

// Count column -> share column -> display name. Same order as the stacks.
const TYPES = [
  { count: 'formal_wage_employment', share: 'share_formal', name: 'Formal wage' },
  { count: 'informal_employment', share: 'share_informal', name: 'Informal' },
  { count: 'self_employment', share: 'share_self_employment', name: 'Self-employment' },
  { count: 'underemployment', share: 'share_underemployment', name: 'Underemployment' },
]

/** Older API payloads carry forecast rows only: fall back to the unweighted
 *  mean of the row shares so the share chart still draws. */
function nationalFromRows(rows) {
  const periods = [...new Set(rows.map(r => r.period))].sort()
  return periods.map(period => {
    const slice = rows.filter(r => r.period === period)
    const n = slice.length || 1
    const out = { period, kind: 'forecast' }
    for (const t of TYPES) {
      out[t.count] = slice.reduce((s, r) => s + Number(r[t.count] || 0), 0)
      out[t.share] = slice.reduce((s, r) => s + Number(r[t.share] || 0), 0) / n
    }
    return out
  })
}

const REGION_COLUMNS = [
  { key: 'region', label: 'Region' },
  ...TYPES.map(t => ({
    key: t.count, label: t.name, align: 'right',
    sortValue: r => Number(r[t.count] || 0),
    render: r => fmtNum(Math.round(Number(r[t.count] || 0))),
  })),
  {
    key: 'total_employment', label: 'Total', align: 'right',
    sortValue: r => Number(r.total_employment || 0),
    render: r => fmtNum(Math.round(Number(r.total_employment || 0))),
  },
  {
    key: 'share_formal', label: 'Formal share', align: 'right', title: 'Formal wage employment as a share of the four types',
    sortValue: r => Number(r.share_formal || 0),
    render: r => fmtPct(Number(r.share_formal || 0) * 100, 1),
  },
]

export default function FormalInformalPage() {
  const { data, loading, error, refetch } = useFetch(getFormalInformal)
  const rows = data?.rows ?? []
  const national = (data?.national?.length ? data.national : nationalFromRows(rows))
    .map(p => ({ ...p, label: p.kind === 'forecast' ? `${p.period} f` : String(p.period) }))
  const latest = data?.latest_year ?? null
  const latestRow = national.find(p => p.period === latest) || null
  const byRegion = data?.by_region ?? []
  const forecastCount = national.filter(p => p.kind === 'forecast').length

  return (
    <div>
      <SectionHeader
        title="Formal vs informal work"
        subtitle="Formal wage, informal, self-employment and underemployment — people in each type, and their shares"
      />
      {error && <ErrorBanner message={error} onRetry={refetch} />}
      {loading && <LoadingSpinner message="Loading absorption shares…" height={280} />}
      {data && (
        <>
          <DataNote tone="simulated">
            {data.caveat} not_from_job_board: {String(data.not_from_job_board)}.
          </DataNote>
          {rows.length === 0 && national.length === 0 ? (
            <EmptyState title="No absorption rows" description="Formal, informal, self-employment and underemployment shares are empty." />
          ) : (
          <>
          {latestRow && (
            <div className="kpi-grid" style={{ marginTop: 16 }} data-testid="absorption-kpis">
              {TYPES.map(t => (
                <KPICard
                  key={t.count}
                  label={`${t.name} · ${latest} (${ecLabel(latest)})`}
                  value={fmtNum(Math.round(Number(latestRow[t.count] || 0)))}
                  delta={`${fmtPct(Number(latestRow[t.share] || 0) * 100, 1)} of ${fmtCompact(latestRow.total_employment)} people`}
                />
              ))}
            </div>
          )}
          <div className="panel">
            <p className="panel-title">People in each type of employment</p>
            <p className="panel-sub">
              National totals in people, {national[0]?.period}–{national[national.length - 1]?.period}.
              {forecastCount > 0 && ` Lighter bars marked "f" are the ${forecastCount} forecast periods (last observed ratios × the Model 2 employment forecast).`}
            </p>
            <ResponsiveContainer width="100%" height={320}>
              <BarChart data={national} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="label" {...axisProps} />
                <YAxis {...axisProps} tickFormatter={fmtCompact} width={56} />
                <Tooltip
                  {...tooltipProps}
                  formatter={v => fmtNum(Math.round(v))}
                  labelFormatter={(_, payload) => {
                    const p = payload?.[0]?.payload
                    return p ? `${p.period} (${ecLabel(p.period)})${p.kind === 'forecast' ? ' · forecast' : ''} · total ${fmtNum(Math.round(p.total_employment || 0))}` : ''
                  }}
                />
                <Legend />
                {TYPES.map((t, i) => (
                  <Bar
                    key={t.count} dataKey={t.count} name={t.name} stackId="people" fill={SERIES[i]}
                    radius={i === TYPES.length - 1 ? RADIUS_V : 0} isAnimationActive={false}
                    {...(i === TYPES.length - 1 ? {} : stackGap)}
                  >
                    {national.map(p => (
                      <Cell key={p.period} fillOpacity={p.kind === 'forecast' ? 0.5 : 1} />
                    ))}
                  </Bar>
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="panel" style={{ marginTop: 16 }}>
            <p className="panel-title">National share of employment type</p>
            <p className="panel-sub">
              {data.shares_method || 'Unweighted mean of region × sector shares.'} Shares sum to 1.
            </p>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={national} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="label" {...axisProps} />
                <YAxis {...axisProps} domain={[0, 1]} tickFormatter={v => fmtPct(v * 100, 0)} />
                <Tooltip {...tooltipProps} formatter={v => fmtPct(v * 100, 1)} />
                <Legend />
                {TYPES.map((t, i) => (
                  <Bar
                    key={t.share} dataKey={t.share} name={t.name} stackId="share" fill={SERIES[i]}
                    radius={i === TYPES.length - 1 ? RADIUS_V : 0} isAnimationActive={false}
                    {...(i === TYPES.length - 1 ? {} : stackGap)}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
          {byRegion.length > 0 && (
            <div className="panel" style={{ marginTop: 16 }} data-testid="absorption-by-region">
              <p className="panel-title">By region · {latest} ({ecLabel(latest)})</p>
              <p className="panel-sub">People in each type of employment, summed over the region&apos;s sectors. Last observed year.</p>
              <DataTable
                columns={REGION_COLUMNS}
                rows={byRegion}
                rowKey="region"
                defaultSort={{ key: 'total_employment', dir: 'desc' }}
                emptyText="No regional rows"
              />
            </div>
          )}
          </>
          )}
        </>
      )}
    </div>
  )
}
