import SectionHeader from '../../components/SectionHeader'
import LoadingSpinner from '../../components/LoadingSpinner'
import ErrorBanner from '../../components/ErrorBanner'
import DataNote from '../../components/DataNote'
import EmptyState from '../../components/EmptyState'
import DataTable from '../../components/DataTable'
import useFetch from '../../hooks/useFetch'
import { getPublicPipeline } from '../../api/roles'
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts'
import { SERIES, axisProps, gridProps, tooltipProps, fmtNum, fmtCompact, fmtPct } from '../../config/chartTheme'
import { ecLabel } from '../../config/calendar'

const num = v => Number(v || 0)

/** Per-year totals from the raw region rows (also the fallback when the API
 *  carries no `national` block). */
function nationalFromRows(rows) {
  const years = [...new Set(rows.map(r => r.year))].sort()
  return years.map(year => {
    const slice = rows.filter(r => r.year === year)
    const sum = key => slice.reduce((s, r) => s + num(r[key]), 0)
    const civil = sum('civil_service_hiring_plan')
    const mega = sum('megaproject_staffing_demand')
    const pub = slice.some(r => r.public_sector_hiring != null) ? sum('public_sector_hiring') : civil + mega
    const priv = sum('private_sector_hiring')
    return {
      year,
      civil_service_hiring_plan: civil,
      megaproject_staffing_demand: mega,
      public_sector_hiring: pub,
      private_sector_hiring: priv,
      combined_hiring: pub + priv,
      private_share_pct: pub + priv > 0 ? Math.round(priv / (pub + priv) * 1000) / 10 : 0,
      freeze: slice.some(r => r.freeze),
    }
  })
}

const REGION_COLUMNS = [
  { key: 'region', label: 'Region' },
  { key: 'public_sector_hiring', label: 'Public', align: 'right', title: 'Civil-service plan + mega-project staffing', sortValue: r => num(r.public_sector_hiring), render: r => fmtNum(num(r.public_sector_hiring)) },
  { key: 'private_sector_hiring', label: 'Private (estimate)', align: 'right', sortValue: r => num(r.private_sector_hiring), render: r => fmtNum(num(r.private_sector_hiring)) },
  { key: 'combined_hiring', label: 'Combined', align: 'right', sortValue: r => num(r.combined_hiring), render: r => fmtNum(num(r.combined_hiring)) },
  { key: 'private_share_pct', label: 'Private share', align: 'right', sortValue: r => num(r.private_share_pct), render: r => fmtPct(r.private_share_pct, 1) },
  { key: 'hiring_policy_state', label: 'Civil-service policy', render: r => r.hiring_policy_state || (r.freeze ? 'freeze' : '—') },
]

export default function PublicHiringPage() {
  const { data, loading, error, refetch } = useFetch(getPublicPipeline)
  const rows = data?.rows ?? []
  const national = data?.national?.length ? data.national : nationalFromRows(rows)
  const latest = data?.latest_year ?? national[national.length - 1]?.year
  const byRegion = data?.by_region?.length
    ? data.by_region
    : rows.filter(r => r.year === latest).map(r => ({
        ...r,
        public_sector_hiring: r.public_sector_hiring ?? num(r.civil_service_hiring_plan) + num(r.megaproject_staffing_demand),
        combined_hiring: r.combined_hiring ?? num(r.public_sector_hiring) + num(r.private_sector_hiring),
      }))
  const latestNat = national.find(r => r.year === latest)
  const defs = data?.definitions || {}

  return (
    <div>
      <SectionHeader
        title="Public and private sector hiring"
        subtitle="Public-sector hiring (civil-service plan and mega-project staffing), private-sector hiring and the combined figure, by year and region"
      />
      {error && <ErrorBanner message={error} onRetry={refetch} />}
      {loading && <LoadingSpinner message="Loading hiring pipeline…" height={280} />}
      {data && (
        <>
          <DataNote tone="simulated">
            Civil-service hiring and mega-project staffing from the simulated public-hiring table (M2.C6).
            Public = {defs.public_sector_hiring || 'civil-service hiring plan + mega-project staffing demand'}.
            Private = {defs.private_sector_hiring || 'jobs created in the private sectors (an estimate)'}.
            Combined = public + private.
          </DataNote>
          {rows.length === 0 ? (
            <EmptyState title="No public-hiring rows" description="Civil-service plan and megaproject staffing are empty." />
          ) : (
            <>
          <div className="panel" style={{ marginTop: 16 }}>
            <p className="panel-title">Public, private and combined hiring · national</p>
            <p className="panel-sub">
              People hired per year, {national[0]?.year}–{national[national.length - 1]?.year}.
              {latestNat && ` In ${latest}: public ${fmtNum(latestNat.public_sector_hiring)}, private ${fmtNum(latestNat.private_sector_hiring)}, combined ${fmtNum(latestNat.combined_hiring)} (private share ${fmtPct(latestNat.private_share_pct, 1)}).`}
            </p>
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={national} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="year" {...axisProps} />
                <YAxis {...axisProps} tickFormatter={fmtCompact} width={56} />
                <Tooltip {...tooltipProps} formatter={v => fmtNum(v)} labelFormatter={y => `${y} (${ecLabel(y)})`} />
                <Legend />
                <Line type="monotone" dataKey="public_sector_hiring" name="Public sector" stroke={SERIES[0]} strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="private_sector_hiring" name="Private sector (estimate)" stroke={SERIES[1]} strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="combined_hiring" name="Combined" stroke={SERIES[2]} strokeWidth={2.5} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
            <DataNote tone="simulated">
              Estimate: {data.estimate_note || 'Private-sector hiring = jobs created in agriculture, construction, finance, ICT and manufacturing plus 30% of health and education job creation (private providers). Public-sector hiring = civil-service plan + mega-project staffing.'}
            </DataNote>
          </div>
          <div className="panel" style={{ marginTop: 16 }} data-testid="hiring-by-region">
            <p className="panel-title">By region · {latest} ({ecLabel(latest)})</p>
            <p className="panel-sub">Public, private and combined hiring in the latest year, with the private share of the combined figure.</p>
            <DataTable
              columns={REGION_COLUMNS}
              rows={byRegion}
              rowKey={(r, i) => r.region ?? i}
              defaultSort={{ key: 'combined_hiring', dir: 'desc' }}
              emptyText="No regional rows"
            />
          </div>
          <div className="panel" style={{ marginTop: 16 }}>
            <p className="panel-title">Freeze flag by year</p>
            <p className="panel-sub">The civil-service hiring policy state applies to public-sector hiring only.</p>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left' }}>Year</th>
                    <th>Civil-service plan</th>
                    <th>Megaproject staffing</th>
                    <th>Public total</th>
                    <th>Private (estimate)</th>
                    <th>Combined</th>
                    <th>Freeze</th>
                  </tr>
                </thead>
                <tbody>
                  {national.map(r => (
                    <tr key={r.year}>
                      <td style={{ textAlign: 'left' }}>{r.year}</td>
                      <td className="num">{fmtNum(r.civil_service_hiring_plan)}</td>
                      <td className="num">{fmtNum(r.megaproject_staffing_demand)}</td>
                      <td className="num">{fmtNum(r.public_sector_hiring)}</td>
                      <td className="num">{fmtNum(r.private_sector_hiring)}</td>
                      <td className="num">{fmtNum(r.combined_hiring)}</td>
                      <td>{r.freeze ? 'freeze' : 'open'}</td>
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
