import {
  AreaChart, Area, LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Legend,
} from 'recharts'

import SectionHeader from '../../components/SectionHeader'
import KPICard from '../../components/KPICard'
import LoadingSpinner from '../../components/LoadingSpinner'
import ErrorBanner from '../../components/ErrorBanner'
import DataNote from '../../components/DataNote'
import useFetch from '../../hooks/useFetch'
import { getMyInstitution } from '../../api/roles'
import {
  SERIES, axisProps, gridProps, tooltipProps, stackGap, RADIUS_V,
  fmtCompact, fmtPct, fmtDelta, deltaDirection, fmtNum,
} from '../../config/chartTheme'
import { ecLabel } from '../../config/calendar'

/** First and last observed points of one series, for the one-line reading. */
function span(rows, key) {
  const pts = rows.filter(r => r[key] != null)
  if (!pts.length) return null
  return { first: pts[0], last: pts[pts.length - 1] }
}

function reading(rows, key, fmt, what) {
  const s = span(rows, key)
  if (!s) return `No ${what.toLowerCase()} series for this institution.`
  const a = s.first[key]
  const b = s.last[key]
  if (s.first.year === s.last.year) return `${what}: ${fmt(b)} in ${s.last.year}.`
  if (a === b) return `${what} held at ${fmt(b)} from ${s.first.year} to ${s.last.year}.`
  return `${what} ${b > a ? 'rose' : 'fell'} from ${fmt(a)} (${s.first.year}) to ${fmt(b)} (${s.last.year}).`
}

const yearLabel = y => `${y} · ${ecLabel(y)}`
const pct = v => fmtPct(v, 1)

export default function InstitutionOverviewPage() {
  const { data: p, loading, error, refetch } = useFetch(getMyInstitution)
  const trends = p?.trends ?? []
  const notes = p?.trends_notes ?? {}

  return (
    <div>
      <SectionHeader
        title={p ? p.institution : 'My institution'}
        subtitle={p ? `${p.type} · ${p.region || p.state}` : 'Loading…'}
      />

      {error && <ErrorBanner message={error} onRetry={refetch} />}
      {loading && <LoadingSpinner message="Loading institution data…" height={300} />}

      {p && (
        <>
          <DataNote tone="simulated">
            Enrolment, applications, capacity utilisation and year-over-year change
            for {p.institution}. Figures are simulated Ethiopian structure until
            an official SIS file is loaded.
          </DataNote>
          <div className="kpi-grid" style={{ marginTop: 16 }}>
            <KPICard
              label="Students on roll"
              value={fmtNum(p.students_on_roll ?? p.latest_enrollment)}
              delta={`First-year intake ${fmtNum(p.intake_latest ?? p.latest_enrollment)} · ${fmtDelta(p.yoy_change_pct)} YoY`}
              deltaDirection={deltaDirection(p.yoy_change_pct)}
              icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 10 12 5 2 10l10 5 10-5ZM6 12v5c0 1 3 3 6 3s6-2 6-3v-5"/></svg>}
            />
            <KPICard
              label="Applications"
              value={fmtNum(p.applications_latest_year ?? p.total_applications)}
              delta={p.applicants_per_place != null ? `${p.applicants_per_place} per first-year place` : 'latest year'}
              deltaDirection="neutral"
              icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 4h18l-7 8v7l-4 2v-9L3 4Z"/></svg>}
            />
            <KPICard
              label="Capacity utilisation"
              value={fmtPct(p.capacity_utilization_pct)}
              delta={`${p.programs} programmes`}
              deltaDirection="neutral"
              icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 21h18M5 21V7l8-4v18M19 21V11l-6-4"/></svg>}
            />
            <KPICard
              label="Employment at 6 months"
              value={fmtPct(p.avg_employment_rate_pct)}
              delta={`yield ${fmtPct(p.avg_yield_rate_pct)}`}
              deltaDirection="up"
              icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 6 9 17l-5-5"/></svg>}
            />
          </div>

          {trends.length > 0 && (
            <>
              <div className="io-block-head">
                <p className="io-block-title">Trends</p>
                <p className="io-block-sub">
                  {trends[0].year}–{trends[trends.length - 1].year} ({ecLabel(trends[0].year)} to {ecLabel(trends[trends.length - 1].year)}).
                  Career outcomes, student progression, how students are financed and academic quality.
                </p>
              </div>
              <div className="card-grid-2 io-trends" data-testid="institution-trends">
                <div className="panel">
                  <p className="panel-title">Career outcomes</p>
                  <p className="panel-sub">Graduates employed within six months, weighted by first-year intake</p>
                  <ResponsiveContainer width="100%" height={200}>
                    <LineChart data={trends} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid {...gridProps} />
                      <XAxis dataKey="year" {...axisProps} />
                      <YAxis {...axisProps} domain={[0, 100]} tickFormatter={v => `${v}%`} width={44} />
                      <Tooltip {...tooltipProps} labelFormatter={yearLabel} formatter={(v, n) => [pct(v), n]} />
                      <Line isAnimationActive={false} type="monotone" dataKey="employment_6mo_pct"
                            name="Employed within 6 months" stroke={SERIES[0]} strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                  <p className="io-reading">{reading(trends, 'employment_6mo_pct', pct, 'Employment within six months')}</p>
                </div>

                <div className="panel">
                  <p className="panel-title">Student progression</p>
                  <p className="panel-sub">Completion and retention, mean across programmes (cohort table)</p>
                  <ResponsiveContainer width="100%" height={200}>
                    <LineChart data={trends} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid {...gridProps} />
                      <XAxis dataKey="year" {...axisProps} />
                      <YAxis {...axisProps} domain={[0, 100]} tickFormatter={v => `${v}%`} width={44} />
                      <Tooltip {...tooltipProps} labelFormatter={yearLabel} formatter={(v, n) => [pct(v), n]} />
                      <Legend wrapperStyle={{ fontSize: 11.5 }} />
                      <Line isAnimationActive={false} type="monotone" dataKey="completion_rate_pct"
                            name="Completion" stroke={SERIES[0]} strokeWidth={2} dot={false} />
                      <Line isAnimationActive={false} type="monotone" dataKey="retention_rate_pct"
                            name="Retention" stroke={SERIES[2]} strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                  <p className="io-reading">
                    {reading(trends, 'completion_rate_pct', pct, 'Completion')}{' '}
                    {reading(trends, 'retention_rate_pct', pct, 'Retention')}
                  </p>
                </div>

                <div className="panel">
                  <p className="panel-title">How students are financed</p>
                  <p className="panel-sub">Self-sponsored against publicly financed students, share of those on roll</p>
                  <ResponsiveContainer width="100%" height={200}>
                    <BarChart data={trends} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid {...gridProps} />
                      <XAxis dataKey="year" {...axisProps} />
                      <YAxis {...axisProps} domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={v => `${v}%`} width={44} />
                      <Tooltip {...tooltipProps} labelFormatter={yearLabel} formatter={(v, n) => [pct(v), n]} />
                      <Legend wrapperStyle={{ fontSize: 11.5 }} />
                      <Bar isAnimationActive={false} dataKey="publicly_financed_share_pct" name="Publicly financed"
                           stackId="fin" fill={SERIES[0]} {...stackGap} />
                      <Bar isAnimationActive={false} dataKey="self_sponsored_share_pct" name="Self-sponsored"
                           stackId="fin" fill={SERIES[1]} radius={RADIUS_V} {...stackGap} />
                    </BarChart>
                  </ResponsiveContainer>
                  <p className="io-reading">{reading(trends, 'self_sponsored_share_pct', pct, 'The self-sponsored share')}</p>
                  {notes.financing && <p className="io-estimate">{notes.financing}</p>}
                </div>

                <div className="panel">
                  <p className="panel-title">Academic quality</p>
                  <p className="panel-sub">International (joint or foreign-accredited) programmes and students, and the share of programmes accredited</p>
                  <ResponsiveContainer width="100%" height={150}>
                    <BarChart data={trends} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid {...gridProps} />
                      <XAxis dataKey="year" {...axisProps} />
                      <YAxis {...axisProps} tickFormatter={fmtCompact} width={44} />
                      <Tooltip {...tooltipProps} labelFormatter={yearLabel} formatter={(v, n) => [fmtNum(v), n]} />
                      <Legend wrapperStyle={{ fontSize: 11.5 }} />
                      <Bar isAnimationActive={false} dataKey="international_programme_count" name="International programmes"
                           fill={SERIES[2]} radius={RADIUS_V} />
                      <Bar isAnimationActive={false} dataKey="international_student_count" name="International students"
                           fill={SERIES[5]} radius={RADIUS_V} />
                    </BarChart>
                  </ResponsiveContainer>
                  <ResponsiveContainer width="100%" height={110}>
                    <LineChart data={trends} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid {...gridProps} />
                      <XAxis dataKey="year" {...axisProps} hide />
                      <YAxis {...axisProps} domain={[0, 100]} ticks={[0, 50, 100]} tickFormatter={v => `${v}%`} width={44} />
                      <Tooltip {...tooltipProps} labelFormatter={yearLabel} formatter={(v, n) => [pct(v), n]} />
                      <Line isAnimationActive={false} type="monotone" dataKey="accreditation_share_pct"
                            name="Programmes accredited" stroke={SERIES[0]} strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                  <p className="io-reading">
                    {reading(trends, 'international_programme_count', fmtNum, 'International programmes')}{' '}
                    {reading(trends, 'accreditation_share_pct', pct, 'The accredited share')}
                  </p>
                  {notes.academic_quality && <p className="io-estimate">{notes.academic_quality}</p>}
                </div>
              </div>
            </>
          )}

          <div className="panel" style={{ marginBottom: 20 }}>
            <p className="panel-title">Students on roll</p>
            <p className="panel-sub">All years of study, 2016–2026</p>
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart data={p.series} margin={{ top: 4, right: 16, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="instEnrol" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={SERIES[0]} stopOpacity={0.26} />
                    <stop offset="100%" stopColor={SERIES[0]} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="year" {...axisProps} />
                <YAxis {...axisProps} tickFormatter={fmtCompact} width={50} />
                <Tooltip {...tooltipProps} formatter={v => [fmtNum(v), 'Students on roll']} />
                <Area isAnimationActive={false} type="monotone" dataKey="students_on_roll" stroke={SERIES[0]}
                      strokeWidth={2} fill="url(#instEnrol)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </>
      )}

      <style>{`
        .io-block-head { margin: 4px 0 12px; }
        .io-block-title { font-size: 15px; font-weight: 600; color: var(--navy); margin: 0; }
        .io-block-sub { font-size: 12.5px; color: var(--text-secondary); margin: 3px 0 0; line-height: 1.5; }
        .io-trends { margin-bottom: 20px; }
        .io-reading {
          font-size: 12.5px; color: var(--navy); margin: 10px 0 0; line-height: 1.5;
          padding-top: 10px; border-top: 1px solid #F4F6FA;
        }
        .io-estimate { font-size: 11.5px; color: var(--text-muted); margin: 6px 0 0; line-height: 1.45; }
        .io-legend {
          display: flex; flex-wrap: wrap; gap: 8px 16px; margin-top: 12px;
          padding-top: 12px; border-top: 1px solid var(--border);
          font-size: 11.5px; color: var(--text-secondary);
        }
        .io-legend span { display: flex; align-items: center; gap: 6px; }
        .io-legend i { width: 10px; height: 10px; border-radius: 3px; flex-shrink: 0; }
        .io-item { padding: 10px 0; border-top: 1px solid #F4F6FA; }
        .io-item:first-of-type { border-top: none; }
        .io-prog { font-size: 13.5px; font-weight: 600; color: var(--navy); }
        .io-why { font-size: 12px; color: var(--text-secondary); margin-top: 3px; line-height: 1.5; }
        .io-empty { font-size: 12.5px; color: var(--text-muted); }
      `}</style>
    </div>
  )
}
