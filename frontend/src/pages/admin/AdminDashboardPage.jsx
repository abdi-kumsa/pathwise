import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  ComposedChart, Line, Area, LineChart, Legend, ReferenceLine,
} from 'recharts'

import SectionHeader from '../../components/SectionHeader'
import LoadingSpinner from '../../components/LoadingSpinner'
import ErrorBanner from '../../components/ErrorBanner'
import DataTable, { StatusWord } from '../../components/DataTable'
import { GAP_STATUS_COLOR } from '../../components/GapTable'
import useFetch from '../../hooks/useFetch'
import { getDashboard, getUsage, getModelRegistry } from '../../api/admin'
import { axisProps, gridProps, tooltipProps, fmtNum, fmtCompact, STATUS } from '../../config/chartTheme'
import { ecLabel, ecFull, ecTick } from '../../config/calendar'

/**
 * Admin home — the management view Dr. Endris presents the project from.
 *
 * One request (/api/admin/dashboard) per filter change. Clicking a slice of
 * the field donut or a university bar filters the whole page; the chips at
 * the top show and clear the active filters.
 *
 * Field colours: eight validated categorical slots (adjacent-pair CVD and
 * normal-vision checks pass), assigned by the fixed field order so a field
 * keeps its colour when others are filtered out.
 */
const FIELD_COLORS = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948']
const ROLE_LABEL = {
  ADMIN: 'Administrator', MOE: 'Ministry of Education', MOL: 'Ministry of Labour and Skills',
  UNIVERSITY: 'University', STUDENT: 'Student',
}
const SHOCK_LABEL = { conflict: 'Conflict', drought: 'Drought', trade_shock: 'AGOA trade shock' }
const spans = (years = []) => {
  const out = []
  let s = null, p = null
  years.forEach(y => {
    if (s == null) { s = y; p = y; return }
    if (y === p + 1) { p = y; return }
    out.push(s === p ? `${s}` : `${s}–${p}`); s = y; p = y
  })
  if (s != null) out.push(s === p ? `${s}` : `${s}–${p}`)
  return out.join(', ')
}
const disruptionText = d => Object.entries(d || {}).filter(([k]) => SHOCK_LABEL[k])
  .map(([k, ys]) => `${SHOCK_LABEL[k]} ${spans(ys)}`).join(' · ')

function Tile({ label, value, note, tone }) {
  return (
    <div className="db-tile">
      <div className="db-tile-label">{label}</div>
      <div className="db-tile-value">{value}</div>
      {note && <div className={`db-tile-note ${tone || ''}`}>{note}</div>}
    </div>
  )
}

function Panel({ title, sub, children, wide, action }) {
  return (
    <section className={`panel db-panel${wide ? ' wide' : ''}`}>
      <header className="db-panel-head">
        <div>
          <p className="panel-title">{title}</p>
          {sub && <p className="panel-sub" style={{ marginBottom: 8 }}>{sub}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  )
}

export default function AdminDashboardPage() {
  const [filters, setFilters] = useState({ year: 2026, region: '', institution: '', field: '' })
  const [group, setGroup] = useState('field')
  const { data, loading, error, refetch } = useFetch(() => getDashboard({ ...filters, group }), [JSON.stringify(filters), group])
  const { data: usage } = useFetch(() => getUsage(30), [])
  const { data: registry } = useFetch(getModelRegistry, [])

  const set = (k, v) => setFilters(f => ({ ...f, [k]: f[k] === v ? '' : v }))
  const fieldOrder = data?.options?.fields ?? []
  const byDept = group === 'department'
  const lastObserved = data?.trend?.length ? data.trend[data.trend.length - 1].year : 2026
  const colorOf = f => FIELD_COLORS[Math.max(0, fieldOrder.indexOf(f)) % FIELD_COLORS.length]

  const trend = useMemo(() => {
    if (!data) return []
    const rows = data.trend.map(r => ({ year: r.year, intake: r.intake, applications: r.applications, students: r.students }))
    const last = rows[rows.length - 1]
    const fc = (data.forecast || []).map(r => ({
      year: r.year, intakeF: r.intake, applicationsF: r.applications,
      range: r.applications_low != null ? [r.applications_low, r.applications_high] : undefined,
    }))
    if (last && fc.length) {
      last.intakeF = last.intake
      last.applicationsF = last.applications
      last.range = [last.applications, last.applications]
    }
    return [...rows, ...fc]
  }, [data])

  const t = data?.tiles
  const active = Object.entries(filters).filter(([k, v]) => v && k !== 'year')
  const loaded = registry?.models?.filter(m => m.status === 'loaded').length
  const totalModels = registry?.models?.length

  return (
    <div className="db">
      <SectionHeader
        title="Dashboard"
        subtitle={`Students, departments, graduates and the labour market across ${data?.tiles?.institutions ?? 50} universities (46 public, 4 private) · years in the Ethiopian calendar`}
      />

      <div className="db-filters" role="group" aria-label="Filters">
        <label>Year
          <select value={filters.year} onChange={e => setFilters(f => ({ ...f, year: Number(e.target.value) }))}>
            {(data?.options?.years ?? [2026]).map(y => <option key={y} value={y}>{ecFull(y)}</option>)}
          </select>
        </label>
        <label>Region
          <select value={filters.region} onChange={e => setFilters(f => ({ ...f, region: e.target.value }))}>
            <option value="">All regions</option>
            {(data?.options?.regions ?? []).map(r => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        <label>University
          <select value={filters.institution} onChange={e => setFilters(f => ({ ...f, institution: e.target.value }))}>
            <option value="">All universities</option>
            {(data?.options?.institutions ?? []).map(r => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        <label>Field
          <select value={filters.field} onChange={e => setFilters(f => ({ ...f, field: e.target.value }))}>
            <option value="">All fields</option>
            {fieldOrder.map(r => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        <div className="db-toggle" role="group" aria-label="Break down by">
          <span>Break down by</span>
          {[['field', 'Field'], ['department', 'Department']].map(([id, label]) => (
            <button key={id} type="button" className={group === id ? 'on' : ''} onClick={() => setGroup(id)}>{label}</button>
          ))}
        </div>
        {active.length > 0 && (
          <div className="db-chips">
            {active.map(([k, v]) => (
              <button key={k} type="button" className="db-chip" onClick={() => setFilters(f => ({ ...f, [k]: '' }))}
                      aria-label={`Clear ${k}`}>{v} <span aria-hidden="true">×</span></button>
            ))}
            <button type="button" className="db-chip clear"
                    onClick={() => setFilters(f => ({ ...f, region: '', institution: '', field: '' }))}>Clear all</button>
          </div>
        )}
      </div>

      {error && <ErrorBanner message={error} onRetry={refetch} />}
      {loading && !data && <LoadingSpinner message="Loading dashboard…" height={360} />}

      {data && (
        <div className={loading ? 'db-body busy' : 'db-body'}>
          <div className="db-tiles">
            <Tile label="Students on roll" value={fmtNum(t.students_on_roll)}
                  note={t.students_change_pct != null ? `${t.students_change_pct > 0 ? '+' : ''}${t.students_change_pct}% on ${ecLabel(filters.year - 1)}` : null}
                  tone={t.students_change_pct > 0 ? 'up' : t.students_change_pct < 0 ? 'down' : ''} />
            <Tile label="First-year intake" value={fmtNum(t.first_year_intake)} note={ecFull(filters.year)} />
            <Tile label="Applications" value={fmtNum(t.applications)}
                  note={t.applicants_per_place != null ? `${t.applicants_per_place} per first-year place` : null} />
            <Tile label="Graduates employed" value={t.graduate_employment_pct != null ? `${t.graduate_employment_pct}%` : '—'}
                  note="within six months" />
            <Tile label="Expected graduates" value={fmtNum(t.expected_graduates_next_year)}
                  note={`vs ${fmtNum(t.labour_demand_next_year)} graduate-entry jobs, ${ecLabel(lastObserved + 1)}`} />
            <Tile label="Models loaded" value={totalModels ? `${loaded} / ${totalModels}` : '—'}
                  note={<Link to="/admin/overview">see platform health</Link>} />
          </div>

          <div className="db-grid">
            {byDept ? (
            <Panel title="Students on roll by department" sub="Coloured by field; click a bar to filter the page by its field">
              <ResponsiveContainer width="100%" height={Math.max(300, data.by_field.length * 24 + 30)}>
                <BarChart data={data.by_field} layout="vertical" margin={{ left: 4, right: 30, top: 4, bottom: 4 }}>
                  <CartesianGrid {...gridProps} horizontal={false} vertical />
                  <XAxis type="number" {...axisProps} tickFormatter={fmtCompact} />
                  <YAxis type="category" dataKey="field" width={230} interval={0} {...axisProps} tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip {...tooltipProps} formatter={(v, n, p) => [`${fmtNum(v)} students · ${p.payload.share_pct}% · ${p.payload.parent_field}`, p.payload.field]} />
                  <Bar dataKey="students" radius={[0, 4, 4, 0]} barSize={13} isAnimationActive={false} cursor="pointer"
                       onClick={(d) => set('field', d?.parent_field ?? d?.payload?.parent_field)}>
                    {data.by_field.map(r => (
                      <Cell key={r.field} fill={colorOf(r.parent_field)}
                            opacity={filters.field && filters.field !== r.parent_field ? 0.35 : 1} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </Panel>
            ) : (
            <Panel title="Students on roll by field" sub="Click a slice to filter the page">
              <div className="db-donut">
                <ResponsiveContainer width="100%" height={260}>
                  <PieChart>
                    <Pie data={data.by_field} dataKey="students" nameKey="field" innerRadius="58%" outerRadius="92%"
                         paddingAngle={1} stroke="var(--white)" strokeWidth={2} isAnimationActive={false}
                         onClick={(d) => set('field', d?.field ?? d?.payload?.field)}>
                      {data.by_field.map(r => (
                        <Cell key={r.field} fill={colorOf(r.field)} cursor="pointer"
                              opacity={filters.field && filters.field !== r.field ? 0.35 : 1} />
                      ))}
                    </Pie>
                    <Tooltip {...tooltipProps} formatter={(v, n, p) => [`${fmtNum(v)} students · ${p.payload.share_pct}%`, p.payload.field]} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="db-donut-centre">
                  <div className="v">{fmtNum(t.students_on_roll)}</div>
                  <div className="l">students</div>
                </div>
              </div>
              <ul className="db-legend">
                {data.by_field.map(r => (
                  <li key={r.field}>
                    <button type="button" onClick={() => set('field', r.field)}
                            className={filters.field === r.field ? 'on' : ''}>
                      <i style={{ background: colorOf(r.field) }} />{r.field}
                      <span>{r.share_pct}%</span>
                    </button>
                  </li>
                ))}
              </ul>
            </Panel>
            )}

            <Panel title="Students on roll by university" sub="Click a bar to filter the page">
              <ResponsiveContainer width="100%" height={Math.max(300, data.by_institution.length * 26 + 30)}>
                <BarChart data={data.by_institution} layout="vertical" margin={{ left: 4, right: 30, top: 4, bottom: 4 }}>
                  <CartesianGrid {...gridProps} horizontal={false} vertical />
                  <XAxis type="number" {...axisProps} tickFormatter={fmtCompact} />
                  <YAxis type="category" dataKey="institution" width={210} interval={0} {...axisProps}
                         tick={{ fontSize: 11, fill: '#475569' }}
                         tickFormatter={n => n.replace(' University', '').replace('University of ', '')} />
                  <Tooltip {...tooltipProps} formatter={(v, n, p) => [`${fmtNum(v)} students · ${p.payload.region} · ${p.payload.type}`, p.payload.institution]} />
                  <Bar dataKey="students" radius={[0, 4, 4, 0]} barSize={13} isAnimationActive={false}
                       onClick={(d) => set('institution', d?.institution ?? d?.payload?.institution)} cursor="pointer">
                    {data.by_institution.map(r => (
                      <Cell key={r.institution} fill={r.type === 'private' ? '#eb6834' : '#2a78d6'}
                            opacity={filters.institution && filters.institution !== r.institution ? 0.35 : 1} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
              <div className="db-keys"><span><i style={{ background: '#2a78d6' }} />Public</span><span><i style={{ background: '#eb6834' }} />Private</span></div>
            </Panel>

            <Panel wide title="Applications and first-year intake"
                   sub={`Observed 2008–${lastObserved - 8} E.C.; dashed lines are the Model 1 forecast from ${ecLabel(lastObserved + 1)}, the current year. Shaded: where applications could land if every department reaches the edge of its own 90% range — wide because national exam-cohort swings cannot be foreseen`}>
              <ResponsiveContainer width="100%" height={300}>
                <ComposedChart data={trend} margin={{ top: 8, right: 24, left: 0, bottom: 0 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="year" {...axisProps} tickFormatter={ecTick} />
                  <YAxis {...axisProps} tickFormatter={fmtCompact} width={56} />
                  <Tooltip {...tooltipProps} labelFormatter={ecFull}
                           formatter={(v, n) => [Array.isArray(v) ? `${fmtNum(v[0])} – ${fmtNum(v[1])}` : fmtNum(v), n]} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <ReferenceLine x={lastObserved} stroke="#CBD5E1" strokeDasharray="4 3" label={{ value: 'forecast →', position: 'insideTopRight', fontSize: 11, fill: '#94A3B8' }} />
                  <Area dataKey="range" name="90% range" stroke="none" fill="rgba(235,104,52,0.12)" isAnimationActive={false} legendType="none" />
                  <Line dataKey="applications" name="Applications" stroke="#eb6834" strokeWidth={2} dot={false} isAnimationActive={false} />
                  <Line dataKey="applicationsF" name="Applications (forecast)" stroke="#eb6834" strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} legendType="none" />
                  <Line dataKey="intake" name="First-year intake" stroke="#2a78d6" strokeWidth={2} dot={false} isAnimationActive={false} />
                  <Line dataKey="intakeF" name="Intake (forecast)" stroke="#2a78d6" strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} legendType="none" />
                </ComposedChart>
              </ResponsiveContainer>
            </Panel>

            <Panel wide title={`Graduates and labour demand by field, ${ecLabel(lastObserved + 1)}`}
                   sub="Expected graduates (Model 3) against graduate-entry openings (Model 2). The word says the status; colour repeats it">
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={data.gap_by_field} margin={{ top: 8, right: 16, left: 0, bottom: 56 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="field" interval={0} angle={-20} textAnchor="end" height={70} {...axisProps} tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis {...axisProps} tickFormatter={fmtCompact} width={56} />
                  <Tooltip {...tooltipProps} formatter={(v, n) => [fmtNum(v), n]} />
                  <Legend wrapperStyle={{ fontSize: 12 }} verticalAlign="top" height={28} />
                  <Bar dataKey="expected_graduates" name="Expected graduates" fill="#2a78d6" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="labour_demand" name="Graduate-entry jobs" fill="#1baf7a" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
              <div className="db-status-row">
                {data.gap_by_field.map(r => (
                  <span key={r.field}><b>{r.field}</b> <StatusWord status={r.status} color={GAP_STATUS_COLOR[r.status] ?? STATUS.warning} /></span>
                ))}
              </div>
            </Panel>

            <Panel title={`Employment and pay by ${byDept ? 'department' : 'field'}`} sub={`Graduates employed within six months, and median monthly earnings, ${ecLabel(filters.year)}`}>
              <DataTable
                rowKey="field"
                defaultSort={{ key: 'employment_rate_pct', dir: 'desc' }}
                rows={data.by_field}
                columns={[
                  { key: 'field', label: 'Field', render: r => <span className="db-field"><i style={{ background: colorOf(r.field) }} />{r.field}</span> },
                  { key: 'employment_rate_pct', label: 'Employed', align: 'right', render: r => (r.employment_rate_pct != null ? `${r.employment_rate_pct}%` : '—') },
                  { key: 'median_earnings_etb_month', label: 'Pay / month', align: 'right', render: r => (r.median_earnings_etb_month != null ? `${fmtNum(r.median_earnings_etb_month)} ETB` : '—') },
                  { key: 'applicants_per_place', label: 'Per seat', title: 'Applicants per first-year place', align: 'right', render: r => r.applicants_per_place ?? '—' },
                ]}
              />
            </Panel>

            <Panel title={`Exam to university, ${ecLabel(data.exam?.year ?? filters.year)}`} sub="Grade 12 national exam candidates, passers and placements into public universities">
              {data.exam?.candidates ? (
                <div className="db-funnel">
                  {[
                    ['Candidates', data.exam.candidates, '#94a3b8'],
                    ['Passed (≥ 50%)', data.exam.passed, '#2a78d6'],
                    ['Placed directly', data.exam.direct_placed, '#1baf7a'],
                    ['Placed via remedial programme', data.exam.remedial_placed, '#eda100'],
                  ].map(([l, v, c]) => (
                    <div key={l} className="db-funnel-row">
                      <div className="db-funnel-label"><span>{l}</span><b>{fmtNum(v)}</b></div>
                      <div className="db-funnel-track"><div style={{ width: `${Math.max(0.8, v / data.exam.candidates * 100)}%`, background: c }} /></div>
                    </div>
                  ))}
                  <p className="db-foot">Pass rate {data.exam.pass_rate_pct}% · {fmtNum(data.exam.placed_total)} placed in total</p>
                </div>
              ) : <p className="panel-sub">No exam figures for this selection.</p>}
            </Panel>

            <Panel wide title="Regions" sub={`Expected graduates against graduate-entry jobs, ${ecLabel(lastObserved + 1)}, with the disruption years (G.C.) behind each region`}>
              <DataTable
                rowKey="region"
                defaultSort={{ key: 'expected_graduates', dir: 'desc' }}
                rows={data.regions}
                rowProps={r => ({ className: 'selectable', onClick: () => set('region', r.region), 'aria-selected': filters.region === r.region })}
                columns={[
                  { key: 'region', label: 'Region' },
                  { key: 'intake', label: 'Intake', align: 'right', render: r => fmtNum(r.intake) },
                  { key: 'expected_graduates', label: 'Graduates', align: 'right', render: r => fmtNum(r.expected_graduates) },
                  { key: 'labour_demand', label: 'Jobs', align: 'right', render: r => fmtNum(r.labour_demand) },
                  { key: 'status', label: 'Status', render: r => (r.status === 'no modelled institution'
                    ? <StatusWord color="#CBD5E1"><span style={{ textTransform: 'none' }}>No university modelled yet</span></StatusWord>
                    : <StatusWord status={r.status} color={GAP_STATUS_COLOR[r.status] ?? STATUS.warning} />) },
                  { key: 'disruption', label: 'Disruption', sortable: false,
                    render: r => (disruptionText(r.disruption)
                      ? <span style={{ color: STATUS.serious, fontSize: 12 }}>{disruptionText(r.disruption)}</span>
                      : <span style={{ color: 'var(--text-muted)' }}>—</span>) },
                ]}
              />
            </Panel>

            <Panel title="Platform usage, last 30 days" sub="Activity recorded in the audit log, by role">
              {usage ? (
                <>
                  <div className="db-mini-tiles">
                    <div><b>{fmtNum(usage.active_users)}</b><span>active users</span></div>
                    <div><b>{fmtNum(usage.sign_ins)}</b><span>sign-ins</span></div>
                    <div><b>{fmtNum(usage.page_views)}</b><span>page views</span></div>
                    <div><b>{fmtNum(usage.events)}</b><span>actions</span></div>
                  </div>
                  <div className="db-usage">
                    <ResponsiveContainer width="45%" height={190}>
                      <PieChart>
                        <Pie data={usage.by_role} dataKey="events" nameKey="role" innerRadius="50%" outerRadius="90%"
                             stroke="var(--white)" strokeWidth={2} isAnimationActive={false}>
                          {usage.by_role.map((r, i) => <Cell key={r.role} fill={FIELD_COLORS[i % FIELD_COLORS.length]} />)}
                        </Pie>
                        <Tooltip {...tooltipProps} formatter={(v, n, p) => [`${fmtNum(v)} actions`, ROLE_LABEL[p.payload.role] ?? p.payload.role]} />
                      </PieChart>
                    </ResponsiveContainer>
                    <ul className="db-legend compact">
                      {usage.by_role.map((r, i) => (
                        <li key={r.role}><span className="static"><i style={{ background: FIELD_COLORS[i % FIELD_COLORS.length] }} />{ROLE_LABEL[r.role] ?? r.role}<span>{fmtNum(r.events)}</span></span></li>
                      ))}
                    </ul>
                  </div>
                  {usage.daily.length > 1 && (
                    <ResponsiveContainer width="100%" height={110}>
                      <LineChart data={usage.daily} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                        <XAxis dataKey="date" {...axisProps} tick={{ fontSize: 10, fill: '#94A3B8' }} tickFormatter={d => d.slice(5)} minTickGap={24} />
                        <YAxis hide />
                        <Tooltip {...tooltipProps} formatter={v => [fmtNum(v), 'actions']} />
                        <Line dataKey="events" stroke="#2a78d6" strokeWidth={2} dot={false} isAnimationActive={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  )}
                </>
              ) : <LoadingSpinner message="Loading usage…" height={160} />}
            </Panel>

            {usage?.by_user?.length > 0 && (
              <Panel wide title="Activity by account, last 30 days"
                     sub="What each user did on the platform: sign-ins, pages opened, searches and analyses run, reports downloaded">
                <DataTable
                  rowKey="user"
                  rows={usage.by_user}
                  defaultSort={{ key: 'events', dir: 'desc' }}
                  columns={[
                    { key: 'user', label: 'Account', render: u => <b>{u.user}</b> },
                    { key: 'role', label: 'Role', render: u => ROLE_LABEL[u.role] ?? u.role },
                    { key: 'sign_ins', label: 'Sign-ins', align: 'right', render: u => fmtNum(u.sign_ins) },
                    { key: 'page_views', label: 'Pages opened', align: 'right', render: u => fmtNum(u.page_views) },
                    { key: 'queries', label: 'Searches and analyses', align: 'right', render: u => fmtNum(u.queries) },
                    { key: 'exports', label: 'Reports downloaded', align: 'right', render: u => fmtNum(u.exports) },
                    { key: 'top_page', label: 'Most-used page', render: u => (u.top_page ? <code className="db-code">{u.top_page}</code> : '—') },
                    { key: 'last_active', label: 'Last active', render: u => (u.last_active ? u.last_active.replace('T', ' ').slice(0, 16) : '—') },
                  ]}
                />
              </Panel>
            )}

            <Panel title="Models" sub="What is loaded and how each forecast is chosen"
                   action={<Link className="db-link" to="/admin/monitoring">Details →</Link>}>
              {registry ? (
                <ul className="db-models">
                  {registry.models.map(m => (
                    <li key={m.id}>
                      <span className={`dot ${m.status === 'loaded' ? 'ok' : 'warm'}`} aria-hidden="true" />
                      <div>
                        <b>{m.name}</b>
                        <span>{m.predicts}</span>
                      </div>
                      <em>{m.status === 'loaded' ? 'Loaded' : 'Warming up'}</em>
                    </li>
                  ))}
                </ul>
              ) : <LoadingSpinner message="Loading models…" height={160} />}
            </Panel>
          </div>
          <p className="db-provenance">{data.provenance}. Not official MoE, MoLS or ESS statistics.</p>
        </div>
      )}

      <style>{`
        .db-filters { display: flex; flex-wrap: wrap; gap: 10px 14px; align-items: flex-end; margin: -4px 0 18px; }
        .db-filters label { display: flex; flex-direction: column; gap: 4px; font-size: 11.5px; color: var(--text-secondary); font-weight: 500; }
        .db-filters select { font: inherit; font-size: 13px; padding: 6px 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--white); color: var(--navy); min-width: 150px; }
        .db-chips { display: flex; gap: 6px; flex-wrap: wrap; }
        .db-chip { font: inherit; font-size: 12px; border: 1px solid var(--blue); color: var(--blue); background: var(--blue-light); border-radius: 999px; padding: 4px 10px; cursor: pointer; }
        .db-chip.clear { border-color: var(--border); color: var(--text-secondary); background: var(--white); }
        .db-body.busy { opacity: .6; transition: opacity .15s; }
        .db-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin-bottom: 16px; }
        .db-tile { background: var(--white); border: 1px solid var(--border); border-radius: var(--radius); padding: 14px 16px; }
        .db-tile-label { font-size: 12px; color: var(--text-secondary); font-weight: 500; }
        .db-tile-value { font-size: 25px; font-weight: 650; letter-spacing: -.015em; margin-top: 4px; color: var(--navy); }
        .db-tile-note { font-size: 11.5px; color: var(--text-muted); margin-top: 4px; }
        .db-tile-note.up { color: var(--green); } .db-tile-note.down { color: var(--red); }
        .db-tile-note a { color: var(--blue); }
        .db-code { font-size: 11.5px; color: var(--navy); }
        .db-toggle { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text-secondary); align-self: flex-end; padding-bottom: 2px; }
        .db-toggle button { border: 1px solid var(--border); background: #fff; border-radius: 999px; padding: 5px 12px; font-size: 12px; color: var(--navy); cursor: pointer; }
        .db-toggle button.on { background: var(--navy); border-color: var(--navy); color: #fff; }
        .db-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
        .db-panel.wide { grid-column: 1 / -1; }
        .db-panel-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
        .db-link { font-size: 12.5px; color: var(--blue); text-decoration: none; white-space: nowrap; }
        .db-donut { position: relative; }
        .db-donut-centre { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; pointer-events: none; }
        .db-donut-centre .v { font-size: 20px; font-weight: 650; color: var(--navy); }
        .db-donut-centre .l { font-size: 11.5px; color: var(--text-muted); }
        .db-legend { list-style: none; display: grid; grid-template-columns: 1fr 1fr; gap: 2px 12px; margin-top: 8px; }
        .db-legend.compact { grid-template-columns: 1fr; align-content: center; flex: 1; }
        .db-legend button, .db-legend .static { all: unset; display: flex; align-items: center; gap: 7px; width: 100%; font-size: 12px; color: var(--text-secondary); padding: 3px 4px; border-radius: 5px; box-sizing: border-box; }
        .db-legend button { cursor: pointer; }
        .db-legend button:hover, .db-legend button.on { background: var(--page); color: var(--navy); }
        .db-legend i, .db-keys i, .db-field i { width: 10px; height: 10px; border-radius: 2px; flex-shrink: 0; display: inline-block; }
        .db-legend span span, .db-legend button span { margin-left: auto; font-variant-numeric: tabular-nums; color: var(--text-muted); }
        .db-keys { display: flex; gap: 14px; font-size: 12px; color: var(--text-secondary); margin-top: 4px; }
        .db-keys span, .db-field { display: inline-flex; align-items: center; gap: 6px; }
        .db-status-row { display: flex; flex-wrap: wrap; gap: 6px 18px; font-size: 12px; margin-top: 6px; color: var(--text-secondary); }
        .db-status-row b { font-weight: 500; color: var(--navy); margin-right: 4px; }
        .db-funnel { display: flex; flex-direction: column; gap: 12px; margin-top: 6px; }
        .db-funnel-label { display: flex; justify-content: space-between; font-size: 12.5px; color: var(--text-secondary); margin-bottom: 4px; }
        .db-funnel-label b { color: var(--navy); }
        .db-funnel-track { height: 14px; background: var(--page); border-radius: 4px; overflow: hidden; }
        .db-funnel-track div { height: 100%; border-radius: 4px; }
        .db-foot { font-size: 12px; color: var(--text-muted); margin-top: 2px; }
        .db-mini-tiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 6px; }
        .db-mini-tiles div { display: flex; flex-direction: column; }
        .db-mini-tiles b { font-size: 18px; color: var(--navy); }
        .db-mini-tiles span { font-size: 11px; color: var(--text-muted); }
        .db-usage { display: flex; align-items: center; gap: 8px; }
        .db-models { list-style: none; display: flex; flex-direction: column; gap: 2px; }
        .db-models li { display: flex; align-items: center; gap: 10px; padding: 7px 4px; border-bottom: 1px solid var(--border); }
        .db-models li:last-child { border-bottom: none; }
        .db-models div { display: flex; flex-direction: column; flex: 1; min-width: 0; }
        .db-models b { font-size: 13px; font-weight: 600; color: var(--navy); }
        .db-models div span { font-size: 11.5px; color: var(--text-muted); }
        .db-models em { font-style: normal; font-size: 11.5px; color: var(--green); font-weight: 600; }
        .db-models .dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
        .db-models .dot.ok { background: var(--green); } .db-models .dot.warm { background: var(--amber); }
        .db-provenance { font-size: 11.5px; color: var(--text-muted); margin-top: 14px; }
        @media (max-width: 1100px) { .db-grid { grid-template-columns: 1fr; } }
      `}</style>
    </div>
  )
}
