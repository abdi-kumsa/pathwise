import {
  LineChart, Line, BarChart, Bar, LabelList, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts'

import SectionHeader from '../../components/SectionHeader'
import LoadingSpinner from '../../components/LoadingSpinner'
import ErrorBanner from '../../components/ErrorBanner'
import DataNote from '../../components/DataNote'
import EmptyState from '../../components/EmptyState'
import DataTable from '../../components/DataTable'
import useFetch from '../../hooks/useFetch'
import { getMigration } from '../../api/roles'
import { SERIES, axisProps, gridProps, tooltipProps, fmtCompact, fmtNum, fmtPct, RADIUS_H } from '../../config/chartTheme'
import { ecLabel } from '../../config/calendar'

const COLUMNS = [
  { key: 'region', label: 'Region of origin' },
  { key: 'skilled_emigration_count', label: 'Skilled emigration', align: 'right', render: r => fmtNum(r.skilled_emigration_count) },
  {
    key: 'largest_brain_drain_sector', label: 'Largest brain-drain sector',
    title: 'Sector with the most skilled emigrants from this region (simulated estimate)',
    render: r => r.largest_brain_drain_sector
      ? `${r.largest_brain_drain_sector} (${fmtPct(r.largest_brain_drain_share_pct, 0)})`
      : '—',
  },
  { key: 'return_migration_count', label: 'Return migration', align: 'right', render: r => fmtNum(r.return_migration_count) },
  {
    key: 'net', label: 'Net outflow', align: 'right', title: 'Skilled emigration minus return migration',
    sortValue: r => Number(r.skilled_emigration_count || 0) - Number(r.return_migration_count || 0),
    render: r => fmtNum(Number(r.skilled_emigration_count || 0) - Number(r.return_migration_count || 0)),
  },
]

const barHeight = n => Math.max(180, 30 * n + 40)

function ReturneeTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const r = payload[0].payload
  return (
    <div style={tooltipProps.contentStyle}>
      <div style={tooltipProps.labelStyle}>{r.sector}</div>
      <div>Returnees working here: <strong>{fmtNum(r.returnee_employment_count)}</strong> ({fmtPct(r.share_pct, 1)})</div>
      <div>Returnee investment: <strong>{fmtNum(r.returnee_investment_etb)} ETB</strong> ({fmtPct(r.investment_share_pct, 1)} of all returnee investment)</div>
    </div>
  )
}

export default function MigrationPage() {
  const { data, loading, error, refetch } = useFetch(getMigration)
  const series = data?.series ?? []
  const years = [...new Set(series.map(r => r.year))].sort()
  const national = years.map(year => {
    const slice = series.filter(r => r.year === year)
    return {
      year,
      skilled_emigration_count: slice.reduce((s, r) => s + Number(r.skilled_emigration_count || 0), 0),
      return_migration_count: slice.reduce((s, r) => s + Number(r.return_migration_count || 0), 0),
    }
  })
  const latestYear = years[years.length - 1]
  const bySector = data?.by_sector?.available ? data.by_sector : null
  const emigration = (bySector?.emigration ?? []).map(r => ({
    ...r,
    label: `${fmtNum(r.skilled_emigration_count)} · ${fmtPct(r.share_pct, 1)}`,
  }))
  const returnees = (bySector?.returnees ?? []).map(r => ({
    ...r,
    label: `${fmtNum(r.returnee_employment_count)} · ${fmtPct(r.share_pct, 1)}`,
    investment_label: `${fmtCompact(r.returnee_investment_etb)} ETB · ${fmtPct(r.investment_share_pct, 1)}`,
  }))
  const topSector = emigration[0]
  const sectorYear = bySector?.year ?? latestYear

  return (
    <div>
      <SectionHeader
        title="Migration and labour supply pressure"
        subtitle="Skilled emigration and return migration where the series exists; which sectors lose the most, and where returnees work or invest"
      />
      {error && <ErrorBanner message={error} onRetry={refetch} />}
      {loading && <LoadingSpinner message="Loading migration…" height={280} />}
      {data && (
        <>
          <DataNote tone="simulated">{data.note || 'Simulated migration series. Shown as unavailable rather than invented where there is no coverage.'}</DataNote>
          {data.available === false && (
            <EmptyState
              title="Migration series unavailable"
              description={data.reason || 'No authorised migration file is on the request path.'}
            />
          )}
          {data.available !== false && (
            <>
              <div className="panel" style={{ marginTop: 16 }}>
                <p className="panel-title">National trend</p>
                <ResponsiveContainer width="100%" height={260}>
                  <LineChart data={national} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid {...gridProps} />
                    <XAxis dataKey="year" {...axisProps} />
                    <YAxis {...axisProps} tickFormatter={fmtCompact} width={56} />
                    <Tooltip {...tooltipProps} formatter={v => fmtNum(v)} />
                    <Legend />
                    <Line type="monotone" dataKey="skilled_emigration_count" name="Skilled emigration" stroke={SERIES[0]} strokeWidth={2} dot={false} isAnimationActive={false} />
                    <Line type="monotone" dataKey="return_migration_count" name="Return migration" stroke={SERIES[1]} strokeWidth={2} dot={false} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              {bySector ? (
                <>
                  <div className="panel" style={{ marginTop: 16 }} data-testid="brain-drain-by-sector">
                    <p className="panel-title">Which sectors lose the most skilled workers · {sectorYear} ({ecLabel(sectorYear)})</p>
                    <p className="panel-sub">
                      Skilled emigrants by sector of training, largest first, with each sector&apos;s share of the national total.
                      {topSector && ` ${topSector.sector} loses the most: ${fmtNum(topSector.skilled_emigration_count)} people, ${fmtPct(topSector.share_pct, 1)} of skilled emigration.`}
                    </p>
                    <ResponsiveContainer width="100%" height={barHeight(emigration.length)}>
                      <BarChart data={emigration} layout="vertical" margin={{ top: 4, right: 110, left: 8, bottom: 0 }}>
                        <CartesianGrid {...gridProps} horizontal={false} vertical />
                        <XAxis type="number" {...axisProps} tickFormatter={fmtCompact} />
                        <YAxis type="category" dataKey="sector" {...axisProps} width={130} />
                        <Tooltip {...tooltipProps} formatter={(v, _n, item) => [`${fmtNum(v)} (${fmtPct(item?.payload?.share_pct, 1)})`, 'Skilled emigration']} />
                        <Bar dataKey="skilled_emigration_count" name="Skilled emigration" fill={SERIES[0]} radius={RADIUS_H} isAnimationActive={false}>
                          <LabelList dataKey="label" position="right" fontSize={11} fill="#0F172A" />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                    <DataNote tone="simulated">Estimate: {bySector.estimate_note}</DataNote>
                  </div>

                  <div className="panel" style={{ marginTop: 16 }} data-testid="returnees-by-sector">
                    <p className="panel-title">Where returnees work and invest · {sectorYear} ({ecLabel(sectorYear)})</p>
                    <p className="panel-sub">
                      Left: returning migrants employed, by sector. Right: what returnees invest in each sector (ETB, current prices). Both ordered by employment; different units, so two scales.
                    </p>
                    <div className="card-grid-2">
                      <div>
                        <p className="panel-sub" style={{ marginBottom: 4 }}>Returnees employed (people)</p>
                        <ResponsiveContainer width="100%" height={barHeight(returnees.length)}>
                          <BarChart data={returnees} layout="vertical" margin={{ top: 4, right: 110, left: 8, bottom: 0 }}>
                            <CartesianGrid {...gridProps} horizontal={false} vertical />
                            <XAxis type="number" {...axisProps} tickFormatter={fmtCompact} />
                            <YAxis type="category" dataKey="sector" {...axisProps} width={130} />
                            <Tooltip {...tooltipProps} content={<ReturneeTooltip />} />
                            <Bar dataKey="returnee_employment_count" name="Returnees employed" fill={SERIES[1]} radius={RADIUS_H} isAnimationActive={false}>
                              <LabelList dataKey="label" position="right" fontSize={11} fill="#0F172A" />
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                      <div>
                        <p className="panel-sub" style={{ marginBottom: 4 }}>Returnee investment (ETB)</p>
                        <ResponsiveContainer width="100%" height={barHeight(returnees.length)}>
                          <BarChart data={returnees} layout="vertical" margin={{ top: 4, right: 110, left: 8, bottom: 0 }}>
                            <CartesianGrid {...gridProps} horizontal={false} vertical />
                            <XAxis type="number" {...axisProps} tickFormatter={fmtCompact} />
                            <YAxis type="category" dataKey="sector" {...axisProps} width={130} />
                            <Tooltip {...tooltipProps} content={<ReturneeTooltip />} />
                            <Bar dataKey="returnee_investment_etb" name="Returnee investment (ETB)" fill={SERIES[2]} radius={RADIUS_H} isAnimationActive={false}>
                              <LabelList dataKey="investment_label" position="right" fontSize={11} fill="#0F172A" />
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                    <DataNote tone="simulated">Estimate: {bySector.estimate_note}</DataNote>
                  </div>
                </>
              ) : (
                <DataNote tone="caution">
                  No sector split of migration is on the request path{data?.by_sector?.reason ? ` (${data.by_sector.reason})` : ''}; the brain-drain and returnee charts are not shown rather than invented.
                </DataNote>
              )}

              <div className="panel" style={{ marginTop: 16 }} data-testid="migration-flow">
                <p className="panel-title">By region{latestYear ? ` · ${latestYear} (${ecLabel(latestYear)})` : ''}</p>
                <p className="panel-sub">
                  No origin–destination matrix exists: region is the origin, emigration goes abroad and return arrives back in the same region.
                  The largest brain-drain sector is a simulated estimate (share of the region&apos;s skilled emigration in brackets).
                </p>
                <DataTable
                  columns={COLUMNS}
                  rows={data.rows || []}
                  rowKey={(r, i) => r.region ?? i}
                  defaultSort={{ key: 'skilled_emigration_count', dir: 'desc' }}
                  emptyText="No regional rows"
                />
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}
