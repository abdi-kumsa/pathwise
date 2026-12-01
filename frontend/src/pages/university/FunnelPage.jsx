import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, ReferenceLine,
} from 'recharts'

import SectionHeader from '../../components/SectionHeader'
import LoadingSpinner from '../../components/LoadingSpinner'
import ErrorBanner from '../../components/ErrorBanner'
import DataNote from '../../components/DataNote'
import EmptyState from '../../components/EmptyState'
import DataTable, { StatusWord } from '../../components/DataTable'
import Sparkline from '../../components/Sparkline'
import useFetch from '../../hooks/useFetch'
import { getInstitutionFunnel } from '../../api/roles'
import {
  SERIES, ORDINAL_BLUE, STATUS, axisProps, gridProps, tooltipProps, RADIUS_H, RADIUS_V,
  colorFor, fmtNum, fmtPct,
} from '../../config/chartTheme'

const STAGES = [
  { key: 'applications', label: 'Applications' },
  { key: 'offers_placement', label: 'Offers / placement' },
  { key: 'acceptance', label: 'Acceptance' },
  { key: 'enrollment', label: 'Enrolment' },
]

// Plain causes the API derives from the Model 1 Layer 2 binding constraint.
// Fixed order so a cause keeps its colour whichever programmes are on screen.
const CAUSES = [
  'No constraint', 'Capacity (seats)', 'Entry requirement',
  'Programme suspended', 'Placement directive', 'Other rule',
]
const causeColor = cause => colorFor(cause, CAUSES)

const bound = r => r.binding_constraint && r.binding_constraint !== 'none'

const COLUMNS = [
  { key: 'program', label: 'Programme' },
  { key: 'trend', label: 'Applications, by year', sortable: false, render: r => <Sparkline values={r.trend ?? []} /> },
  { key: 'applications_count', label: 'Applications', align: 'right', render: r => fmtNum(r.applications_count) },
  { key: 'offers_count', label: 'Offers', align: 'right', render: r => fmtNum(r.offers_count) },
  { key: 'denial_rate_pct', label: 'Turned away', align: 'right', title: 'Applicants without an offer, share of applications',
    render: r => (r.denial_rate_pct == null ? '—' : fmtPct(r.denial_rate_pct, 0)) },
  { key: 'accepted_offers_count', label: 'Accepted', align: 'right', render: r => fmtNum(r.accepted_offers_count) },
  { key: 'yield_rate_pct', label: 'Yield', align: 'right', render: r => (r.yield_rate_pct == null ? '—' : fmtPct(r.yield_rate_pct, 0)) },
  {
    key: 'binding_constraint', label: 'Binding constraint',
    render: r => (
      <StatusWord status={r.binding_constraint || 'none'} color={bound(r) ? STATUS.serious : STATUS.good}>
        {(r.binding_constraint || 'none').replace(/_/g, ' ')}
      </StatusWord>
    ),
  },
]

const CAPACITY_COLUMNS = [
  { key: 'program', label: 'Programme', render: r => (
    <span>{r.program}{r.field ? <span className="fn-field">{r.field}</span> : null}</span>) },
  { key: 'denial_rate_pct', label: 'Turned away', align: 'right',
    render: r => (r.denial_rate_pct == null ? '—' : fmtPct(r.denial_rate_pct, 0)) },
  { key: 'denial_cause', label: 'Cause', render: r => (
    <StatusWord color={causeColor(r.denial_cause)}>{r.denial_cause}</StatusWord>) },
  { key: 'faculty_student_ratio', label: 'Students per teacher', align: 'right',
    render: r => (r.faculty_student_ratio == null ? '—' : Number(r.faculty_student_ratio).toFixed(1)) },
  { key: 'beds_per_student', label: 'Dorm beds per student', align: 'right',
    render: r => (r.beds_per_student == null ? '—' : Number(r.beds_per_student).toFixed(2)) },
  { key: 'laboratory_count', label: 'Labs', align: 'right', render: r => fmtNum(r.laboratory_count) },
  { key: 'classroom_count', label: 'Classrooms', align: 'right', render: r => fmtNum(r.classroom_count) },
]

export default function FunnelPage() {
  const { data, loading, error, refetch } = useFetch(getInstitutionFunnel)
  const stages = data?.stages ?? {}
  const allRows = data?.rows ?? []
  const latestYear = [...new Set(allRows.map(r => r.academic_year || r.year).filter(Boolean))].sort().at(-1)
  const rows = latestYear
    ? allRows.filter(r => (r.academic_year || r.year) === latestYear)
    : allRows.slice(0, 24)
  const counts = STAGES.map(s => Number(stages[s.key] || 0))
  const max = Math.max(...counts, 1)
  const constrainedLoss = rows.filter(bound)

  const denial = data?.denial ?? { rows: [], causes: [] }
  const denialRows = [...(denial.rows ?? [])]
    .sort((a, b) => (b.denial_rate_pct ?? 0) - (a.denial_rate_pct ?? 0))
  const causesShown = denial.causes?.length ? denial.causes : CAUSES
  const turnedAway = denialRows.filter(r => (r.denial_rate_pct ?? 0) > 0)
  const dropout = data?.dropout_by_field ?? { rows: [] }
  const dropoutRows = dropout.rows ?? []

  return (
    <div>
      <SectionHeader
        title="Where applicants drop out"
        subtitle={data ? `${data.institution}: applications, offers, acceptance and enrolment` : 'Loading…'}
      />
      {error && <ErrorBanner message={error} onRetry={refetch} />}
      {loading && <LoadingSpinner message="Loading funnel…" height={280} />}
      {data && (
        <>
          <DataNote tone="simulated">
            Where a drop is on the constraint side, the binding rule is named. Loss between offers and acceptance is yield, on the demand side.
          </DataNote>
          {counts.every(c => c === 0) && (
            <EmptyState title="Empty funnel" description="No applications or constrained enrolment for this institution." />
          )}
          <div className="panel" style={{ marginTop: 16 }}>
            <p className="panel-title">Funnel stages</p>
            <div className="funnel" style={{ display: 'flex', flexDirection: 'column', gap: 18, marginTop: 8 }}>
              {STAGES.map((s, i) => {
                const count = counts[i]
                const prev = i === 0 ? null : counts[i - 1]
                const pct = (count / max) * 100
                const fill = ORDINAL_BLUE[i] ?? ORDINAL_BLUE[ORDINAL_BLUE.length - 1]
                return (
                  <div key={s.key}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                      <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--navy)' }}>{s.label}</span>
                      <span style={{ fontWeight: 600 }}>{fmtNum(count)}</span>
                    </div>
                    <div style={{ height: 26, background: 'var(--page)', borderRadius: 6, overflow: 'hidden' }}>
                      <div style={{ width: `${Math.max(pct, 1.5)}%`, height: '100%', background: fill, borderRadius: 6 }} />
                    </div>
                    {prev != null && (
                      <span style={{ display: 'block', fontSize: 11, color: 'var(--text-muted)', marginTop: 5 }}>
                        {prev ? `${((count / prev) * 100).toFixed(1)}% of previous stage` : '—'}
                      </span>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {denialRows.length > 0 && (
            <div className="panel" style={{ marginTop: 16 }} data-testid="denial-causes">
              <p className="panel-title">Why applicants are turned away{denial.year ? ` · ${denial.year}` : ''}</p>
              <p className="panel-sub">
                Share of applicants who did not get an offer, coloured by the rule that binds the programme&apos;s intake
                (Model 1, Layer 2).{' '}
                {turnedAway.length
                  ? `${turnedAway.length} of ${denialRows.length} programmes turn applicants away.`
                  : 'No programme turned applicants away in the latest year.'}
              </p>
              <ResponsiveContainer width="100%" height={Math.max(220, denialRows.length * 26 + 40)}>
                <BarChart data={denialRows} layout="vertical" margin={{ top: 4, right: 40, left: 8, bottom: 0 }}>
                  <CartesianGrid {...gridProps} horizontal={false} vertical />
                  <XAxis type="number" {...axisProps} domain={[0, 100]} tickFormatter={v => `${v}%`} />
                  <YAxis type="category" dataKey="program" {...axisProps} width={164}
                         tick={{ fontSize: 10, fill: '#64748B' }} />
                  <Tooltip {...tooltipProps}
                           formatter={(v, _n, p) => [`${fmtPct(v)} · ${p.payload.denial_cause}`, 'Turned away']} />
                  <Bar isAnimationActive={false} dataKey="denial_rate_pct" radius={RADIUS_H} barSize={14}>
                    {denialRows.map(r => <Cell key={r.program} fill={causeColor(r.denial_cause)} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
              <p className="fn-legend">
                {causesShown.map(c => (
                  <span key={c}><i style={{ background: causeColor(c) }} />{c}</span>
                ))}
              </p>
            </div>
          )}

          {denialRows.length > 0 && (
            <div className="panel" style={{ marginTop: 16 }} data-testid="capacity-behind-denials">
              <p className="panel-title">Capacity behind the denials{denial.capacity_year ? ` · ${denial.capacity_year}` : ''}</p>
              <p className="panel-sub">
                Teaching staff, dormitory beds, laboratories and classrooms behind each programme&apos;s intake.
              </p>
              <DataTable
                columns={CAPACITY_COLUMNS}
                rows={denialRows}
                rowKey="program"
                defaultSort={{ key: 'denial_rate_pct', dir: 'desc' }}
                emptyText="No capacity rows for the latest year"
              />
              {denial.note && <p className="fn-estimate">{denial.note}</p>}
            </div>
          )}

          {dropoutRows.length > 0 && (
            <div className="panel" style={{ marginTop: 16 }} data-testid="dropout-by-field">
              <p className="panel-title">Dropout rate by field{dropout.year ? ` · ${dropout.year}` : ''}</p>
              <p className="panel-sub">
                Mean of each field&apos;s programmes from the cohort table; the dashed line is the institution-wide mean
                {dropout.institution_mean_pct != null ? ` (${fmtPct(dropout.institution_mean_pct)})` : ''}.
              </p>
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={dropoutRows} margin={{ top: 12, right: 16, left: 0, bottom: 8 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="field" interval={0} angle={-22} textAnchor="end" height={78} {...axisProps}
                         tick={{ fontSize: 10, fill: '#64748B' }} />
                  <YAxis {...axisProps} tickFormatter={v => `${v}%`} width={44} />
                  <Tooltip {...tooltipProps}
                           formatter={(v, _n, p) => [
                             `${fmtPct(v)} · ${p.payload.programmes} programme${p.payload.programmes === 1 ? '' : 's'}`,
                             'Dropout',
                           ]} />
                  {dropout.institution_mean_pct != null && (
                    <ReferenceLine y={dropout.institution_mean_pct} stroke="#64748B" strokeDasharray="4 4"
                                   label={{ value: `Institution ${fmtPct(dropout.institution_mean_pct)}`,
                                            position: 'insideTopRight', fontSize: 11, fill: '#64748B' }} />
                  )}
                  <Bar isAnimationActive={false} dataKey="dropout_rate_pct" fill={SERIES[0]} radius={RADIUS_V} barSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="panel" style={{ marginTop: 16 }}>
            <p className="panel-title">By programme{latestYear ? ` · ${latestYear}` : ''}</p>
            <p className="panel-sub">
              {constrainedLoss.length
                ? `${constrainedLoss.length} of ${rows.length} programmes lose seats to a constraint rather than to demand.`
                : 'No programme is bound by a constraint on the latest run.'}
            </p>
            <DataTable
              columns={COLUMNS}
              rows={rows}
              rowKey={r => `${r.program}-${r.academic_year || r.year || ''}`}
              defaultSort={{ key: 'applications_count', dir: 'desc' }}
              emptyText="No programmes in the latest year"
            />
          </div>
        </>
      )}

      <style>{`
        .fn-legend {
          display: flex; flex-wrap: wrap; gap: 8px 16px; margin-top: 12px; padding-top: 12px;
          border-top: 1px solid var(--border); font-size: 11.5px; color: var(--text-secondary);
        }
        .fn-legend span { display: flex; align-items: center; gap: 6px; }
        .fn-legend i { width: 10px; height: 10px; border-radius: 3px; flex-shrink: 0; }
        .fn-field { display: block; font-size: 10.5px; color: var(--text-muted); margin-top: 1px; }
        .fn-estimate { font-size: 11.5px; color: var(--text-muted); margin: 10px 0 0; line-height: 1.45; }
      `}</style>
    </div>
  )
}
