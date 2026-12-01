import { useMemo, useState } from 'react'

import SectionHeader from '../../components/SectionHeader'
import LoadingSpinner from '../../components/LoadingSpinner'
import ErrorBanner from '../../components/ErrorBanner'
import DataNote from '../../components/DataNote'
import EmptyState from '../../components/EmptyState'
import useFetch from '../../hooks/useFetch'
import { getPathways, getPathwayEstimate } from '../../api/student'
import { SERIES, STATUS, fmtNum } from '../../config/chartTheme'
import { ecLabel } from '../../config/calendar'

const ROW = 32

/**
 * Programme-to-occupation map plus an estimate form: pick a programme, give an
 * exam score or GPA, and read which job the programme leads to, how many of
 * its graduates are in work at six and twelve months, how long the wait is
 * and what it pays. Every figure is a simulated estimate with its method shown.
 */
export default function PathwayMapPage() {
  const { data, loading, error, refetch } = useFetch(getPathways)
  const [selected, setSelected] = useState(null)
  const [form, setForm] = useState({ program: '', stream: 'natural', gradeKind: 'exam', grade: '' })
  const [estimate, setEstimate] = useState(null)
  const [busy, setBusy] = useState(false)
  const [estError, setEstError] = useState(null)
  const programs = useMemo(() => data?.programs ?? [], [data])
  const occupations = useMemo(() => data?.occupations ?? [], [data])
  const edges = useMemo(() => data?.edges ?? [], [data])

  const height = Math.max(360, 56 + Math.max(programs.length, occupations.length) * ROW)
  const layout = useMemo(() => {
    const left = programs.map((p, i) => ({
      id: p.program, kind: 'program', label: p.program, sub: p.field, x: 28, y: 28 + i * ROW,
    }))
    const step = occupations.length > 1 ? (height - 56) / (occupations.length - 1) : 0
    const right = occupations.map((o, i) => ({
      id: o.occupation, kind: 'occupation', label: o.occupation, sub: o.field, x: 520, y: 28 + i * step,
    }))
    const nodes = [...left, ...right]
    const byId = Object.fromEntries(nodes.map(n => [n.id, n]))
    const links = edges
      .filter(e => byId[e.source] && byId[e.target])
      .map(e => ({ ...e, a: byId[e.source], b: byId[e.target] }))
    return { nodes, links }
  }, [programs, occupations, edges, height])

  const related = selected
    ? edges.filter(e => e.source === selected || e.target === selected)
    : []

  const pick = (n) => {
    setSelected(n.id)
    if (n.kind === 'program') setForm(f => ({ ...f, program: n.id }))
  }

  async function submit(e) {
    e.preventDefault()
    if (!form.program) return
    setBusy(true)
    setEstError(null)
    try {
      const params = { program: form.program, stream: form.stream }
      if (form.grade !== '') params[form.gradeKind === 'gpa' ? 'gpa' : 'exam_score'] = Number(form.grade)
      setEstimate(await getPathwayEstimate(params))
    } catch (err) {
      const detail = err?.response?.data?.detail
      setEstError(Array.isArray(detail) ? detail.map(d => d.msg).join(' ') : (detail ?? err.message))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <SectionHeader
        title="Programme-to-occupation pathways"
        subtitle="Which job a programme leads to, how likely and how soon — enter your grade, or click a node to highlight links"
      />
      {error && <ErrorBanner message={error} onRetry={refetch} />}
      {loading && <LoadingSpinner message="Loading pathways…" height={280} />}
      {data && (
        <>
          <DataNote tone="simulated">{data.note}</DataNote>

          <form className="panel pw-form" onSubmit={submit} data-testid="pathway-form">
            <label>Programme (department)
              <select required value={form.program} onChange={e => setForm(f => ({ ...f, program: e.target.value }))}
                      aria-label="Programme">
                <option value="">Choose a programme…</option>
                {programs.map(p => <option key={p.program} value={p.program}>{p.program} · {p.field}</option>)}
              </select>
            </label>
            <fieldset>
              <legend>Your stream</legend>
              {[['natural', 'Natural science'], ['social', 'Social science']].map(([id, label]) => (
                <label key={id} className={`pw-pill${form.stream === id ? ' on' : ''}`}>
                  <input type="radio" name="pw-stream" value={id} checked={form.stream === id}
                         onChange={() => setForm(f => ({ ...f, stream: id }))} />
                  {label}
                </label>
              ))}
            </fieldset>
            <label>{form.gradeKind === 'gpa' ? 'GPA (0–4)' : 'Exam result (%)'}
              <div className="pw-grade">
                <select value={form.gradeKind} aria-label="Grade type"
                        onChange={e => setForm(f => ({ ...f, gradeKind: e.target.value, grade: '' }))}>
                  <option value="exam">Exam %</option>
                  <option value="gpa">GPA</option>
                </select>
                <input type="number" value={form.grade} aria-label="Grade"
                       min="0" max={form.gradeKind === 'gpa' ? 4 : 100} step={form.gradeKind === 'gpa' ? 0.01 : 0.1}
                       placeholder={form.gradeKind === 'gpa' ? 'e.g. 3.2' : 'e.g. 58'}
                       onChange={e => setForm(f => ({ ...f, grade: e.target.value }))} />
              </div>
              <span className="pw-hint">Optional. Exam: your score out of 600 ÷ 6. Leave empty for the programme average.</span>
            </label>
            <button type="submit" className="pw-go" disabled={busy || !form.program}>
              {busy ? 'Estimating…' : 'Estimate my pathway'}
            </button>
          </form>
          {estError && <ErrorBanner message={estError} />}
          {estimate && !busy && <EstimateCard est={estimate} />}

          {layout.nodes.length === 0 ? (
            <EmptyState title="No pathway nodes" description="Programme and occupation joins are empty." />
          ) : (
            <div className="panel" style={{ marginTop: 16 }} data-testid="pathway-graph">
              <p className="panel-title">Pathway graph</p>
              <p className="panel-sub">Programmes on the left, occupations on the right. Clicking a programme fills the form above.</p>
              <svg viewBox={`0 0 720 ${height}`} width="100%" height={height} role="img" aria-label="Programme to occupation pathway graph">
                {layout.links.map((e, i) => {
                  const on = selected && (e.source === selected || e.target === selected)
                  return (
                    <path
                      key={`${e.source}-${e.target}-${i}`}
                      d={`M ${e.a.x + 8} ${e.a.y} C 260 ${e.a.y}, 300 ${e.b.y}, ${e.b.x - 8} ${e.b.y}`}
                      fill="none"
                      stroke={on ? SERIES[0] : '#CBD5E1'}
                      strokeWidth={on ? 2.4 : 1}
                    />
                  )
                })}
                {layout.nodes.map(n => (
                  <g key={`${n.kind}-${n.id}`} onClick={() => pick(n)} style={{ cursor: 'pointer' }}
                     data-testid={n.kind === 'program' ? 'program-node' : 'occupation-node'}>
                    <circle
                      cx={n.x}
                      cy={n.y}
                      r={selected === n.id ? 7 : 5}
                      fill={n.kind === 'program' ? SERIES[0] : SERIES[1]}
                    />
                    <text x={n.kind === 'program' ? n.x + 12 : n.x - 12} y={n.y + 4}
                      textAnchor={n.kind === 'program' ? 'start' : 'end'}
                      fontSize="11" fill={selected === n.id ? SERIES[0] : '#334155'}>
                      {n.label}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
          )}
          <div className="panel" style={{ marginTop: 16 }}>
            <p className="panel-title">{selected ? `Links from ${selected}` : 'Select a node'}</p>
            {!selected && <EmptyState title="Nothing selected" description="Pick a programme or occupation on the graph." />}
            {related.map((e, i) => (
              <div key={i} style={{ padding: '8px 0', borderBottom: '1px solid var(--border)', color: STATUS.good }}>
                {e.source} → {e.target}
                {e.sector ? ` · ${e.sector}` : ''}
              </div>
            ))}
          </div>
          <style>{`
            .pw-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px 18px; margin-top: 16px; align-items: end; }
            .pw-form label, .pw-form fieldset { display: flex; flex-direction: column; gap: 5px; font-size: 12px; font-weight: 600; color: var(--text-secondary); }
            .pw-form fieldset { border: 0; padding: 0; margin: 0; flex-direction: row; flex-wrap: wrap; align-items: center; }
            .pw-form legend { width: 100%; margin-bottom: 5px; }
            .pw-form input[type=number], .pw-form select { border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; font-size: 13.5px; color: var(--navy); background: #fff; }
            .pw-grade { display: grid; grid-template-columns: 96px 1fr; gap: 6px; }
            .pw-pill { flex-direction: row !important; align-items: center; border: 1px solid var(--border); border-radius: 999px; padding: 6px 12px; cursor: pointer; color: var(--navy) !important; margin-right: 6px; }
            .pw-pill input { display: none; }
            .pw-pill.on { background: var(--navy); border-color: var(--navy); color: #fff !important; }
            .pw-hint { font-weight: 400; font-size: 11px; color: var(--text-muted); }
            .pw-go { justify-self: start; background: var(--navy); color: #fff; border: 0; border-radius: 8px; padding: 10px 18px; font-weight: 600; cursor: pointer; }
            .pw-go:disabled { opacity: .6; }
            .pw-result { margin-top: 16px; border-left: 4px solid ${SERIES[0]}; }
            .pw-result p { font-size: 14px; color: var(--navy); line-height: 1.55; margin: 0 0 8px; }
            .pw-stats { display: flex; flex-wrap: wrap; gap: 10px 22px; font-size: 12.5px; color: var(--text-secondary); margin: 6px 0 10px; }
            .pw-stats b { color: var(--navy); font-size: 15px; }
          `}</style>
        </>
      )}
    </div>
  )
}

function EstimateCard({ est }) {
  const occ = (est.occupations ?? []).map(o => `${o.occupation}${o.sector ? ` (${o.sector})` : ''}`).join(', ') || 'no mapped occupation'
  const g = est.grade ?? {}
  const gradeIntro = g.input === 'exam'
    ? `Your exam score of ${g.exam_score}% places you in the `
    : g.input === 'gpa'
      ? `Your GPA of ${g.gpa} counts as the `
      : ''
  const dist = g.distribution
  return (
    <div className="panel pw-result" data-testid="pathway-estimate">
      <p className="panel-title">Your estimated pathway · {est.program}</p>
      <p>
        <b>Likely occupation: {occ}.</b> About <b>{est.employment_6mo_pct}%</b> of graduates of this programme are
        working within 6 months and <b>{est.employment_12mo_pct}%</b> within a year; typical wait{' '}
        <b>{est.months_to_first_job != null ? `${est.months_to_first_job} months` : 'not known'}</b>; starting pay about{' '}
        <b>{est.starting_pay_etb_month != null ? `ETB ${fmtNum(est.starting_pay_etb_month)} a month` : 'not known'}</b>.
        {g.quartile ? <> {gradeIntro}<b>{g.quartile}</b> {g.text}.</> : <> {g.text}</>}
      </p>
      <div className="pw-stats">
        <span>Programme average (unadjusted): <b>{est.unadjusted?.employment_6mo_pct}%</b> at 6 months · <b>{est.unadjusted?.months_to_first_job} months</b> wait</span>
        {dist && <span>Field exam scores {ecLabel(dist.year)}, {dist.band}: p25 <b>{dist.p25}</b> · p50 <b>{dist.p50}</b> · p75 <b>{dist.p75}</b> · cut-off <b>{dist.cutoff}</b></span>}
        <span>Based on <b>{est.institutions}</b> institutions, {ecLabel(est.year)}</span>
      </div>
      {est.stream_note && <DataNote tone="caution">{est.stream_note}</DataNote>}
      {est.same_rate_note && <DataNote tone="caution">{est.same_rate_note}</DataNote>}
      <DataNote tone="simulated">{est.method}</DataNote>
    </div>
  )
}
