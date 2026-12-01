import { useState } from 'react'

import SectionHeader from '../../components/SectionHeader'
import ErrorBanner from '../../components/ErrorBanner'
import LoadingSpinner from '../../components/LoadingSpinner'
import DataNote from '../../components/DataNote'
import DataTable, { StatusWord } from '../../components/DataTable'
import { GAP_STATUS_COLOR } from '../../components/GapTable'
import { getStudyOptions } from '../../api/student'
import { fmtNum, STATUS } from '../../config/chartTheme'
import { ecLabel } from '../../config/calendar'
import { REGIONS } from '../../config/regions'

/**
 * What should I study? The student enters their national exam result and
 * stream (and, optionally, home region and a field of interest) and gets the
 * departments open to them, ranked by what happens to graduates.
 *
 * Every factor and weight is shown. It is guidance, not placement: the
 * Ministry places students from every applicant's score and choices.
 */
const FIELDS = {
  natural: ['Engineering & Technology', 'Medicine & Health Sciences', 'Natural & Computational Sciences', 'Agriculture & Life Sciences'],
  social: ['Business & Economics', 'Social Sciences & Humanities', 'Law', 'Education'],
}
const FACTOR_LABEL = {
  employment: 'Graduates in work', job_outlook: 'Jobs outlook', pay: 'Pay',
  competition: 'Less crowded', near_home: 'Near home',
}
const FACTOR_COLOR = {
  employment: '#2a78d6', job_outlook: '#1baf7a', pay: '#eda100', competition: '#6250d6', near_home: '#e87ba4',
}
const ROUTE_TONE = { direct: STATUS.good, remedial: STATUS.warning, not_eligible: STATUS.critical }

export default function StudyOptionsPage() {
  const [form, setForm] = useState({ stream: 'natural', score_pct: '', region: '', interest: '', female: false })
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const set = (k, v) => setForm(f => ({ ...f, [k]: v, ...(k === 'stream' ? { interest: '' } : {}) }))

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      setResult(await getStudyOptions({ ...form, score_pct: Number(form.score_pct) }))
    } catch (err) {
      setError(err?.response?.data?.detail ?? err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <SectionHeader
        title="What should I study?"
        subtitle="Enter your national exam result to see the departments open to you, ranked by what happens to their graduates"
      />
      <DataNote tone="simulated">
        Guidance only. Placement is decided by the Ministry of Education from every applicant&apos;s score and
        choices. Figures are simulated Ethiopian data until official files replace them.
      </DataNote>

      <form className="panel so-form" onSubmit={submit}>
        <fieldset>
          <legend>Your stream</legend>
          {[['natural', 'Natural science'], ['social', 'Social science']].map(([id, label]) => (
            <label key={id} className={`so-pill${form.stream === id ? ' on' : ''}`}>
              <input type="radio" name="stream" value={id} checked={form.stream === id} onChange={() => set('stream', id)} />
              {label}
            </label>
          ))}
        </fieldset>
        <label>Exam result (%)
          <input type="number" min="0" max="100" step="0.1" required value={form.score_pct}
                 placeholder="e.g. 54" onChange={e => set('score_pct', e.target.value)} />
          <span className="so-hint">Your score out of 600 ÷ 6. The pass mark is 50%.</span>
        </label>
        <label>Home region (optional)
          <select value={form.region} onChange={e => set('region', e.target.value)}>
            <option value="">Anywhere</option>
            {REGIONS.map(r => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        <label>Field you are interested in (optional)
          <select value={form.interest} onChange={e => set('interest', e.target.value)}>
            <option value="">Any field in my stream</option>
            {FIELDS[form.stream].map(f => <option key={f} value={f}>{f}</option>)}
          </select>
        </label>
        <label className="so-check">
          <input type="checkbox" checked={form.female} onChange={e => set('female', e.target.checked)} />
          Female (the remedial entry mark is lower: 228 instead of 240 out of 600)
        </label>
        <button type="submit" className="so-go" disabled={busy}>{busy ? 'Finding departments…' : 'Show my options'}</button>
      </form>

      {error && <ErrorBanner message={error} />}
      {busy && <LoadingSpinner message="Ranking departments…" height={200} />}

      {result && !busy && (
        <>
          <div className="panel so-route" style={{ borderLeftColor: ROUTE_TONE[result.route] }}>
            <p className="panel-title">
              {result.route === 'direct' ? 'You can enter a degree programme directly'
                : result.route === 'remedial' ? 'Remedial programme first' : 'University entry is not open this year'}
            </p>
            <p className="panel-sub" style={{ marginBottom: 0 }}>{result.route_text}</p>
          </div>

          {result.by_field?.length > 0 && (
            <div className="panel" style={{ marginTop: 16 }} data-testid="which-field">
              <p className="panel-title">Which field?</p>
              <p className="panel-sub">
                {result.by_field.length} field{result.by_field.length === 1 ? '' : 's'} open to your stream and score,
                ranked by the average score of their eligible departments. {result.method_by_field} Outcomes are
                for {ecLabel(result.year)} and simulated.
              </p>
              <DataTable
                rowKey="field"
                rows={result.by_field}
                searchable={false}
                columns={[
                  { key: 'rank', label: '#', align: 'right', width: 44 },
                  { key: 'field', label: 'Field', render: r => (
                    <div><b>{r.field}</b><div className="so-sub">Best match: {r.best_department} at {r.best_institution}</div></div>) },
                  { key: 'departments', label: 'Eligible departments', align: 'right' },
                  { key: 'mean_score', label: 'Average score', align: 'right' },
                  { key: 'employment_rate_pct', label: 'In work after 6 months', align: 'right',
                    render: r => (r.employment_rate_pct != null ? `${r.employment_rate_pct}%` : '—') },
                  { key: 'median_pay_etb_month', label: 'Median pay / month', align: 'right',
                    render: r => (r.median_pay_etb_month != null ? `${fmtNum(r.median_pay_etb_month)} ETB` : '—') },
                  { key: 'job_outlook', label: 'Jobs outlook', render: r => (
                    <StatusWord status={r.job_outlook} color={GAP_STATUS_COLOR[r.job_outlook] ?? STATUS.warning} />) },
                  { key: 'reason', label: 'Why', sortable: false, render: r => <span className="so-reason">{r.reason}</span> },
                ]}
              />
            </div>
          )}

          {result.rows.length > 0 && (
            <div className="panel" style={{ marginTop: 16 }}>
              <p className="panel-title">Which department, and where? Your top {result.rows.length}</p>
              <p className="panel-sub">
                {result.method} Outcomes are for {ecLabel(result.year)}.
              </p>
              <div className="so-key">
                {Object.entries(result.weights).map(([k, w]) => (
                  <span key={k}><i style={{ background: FACTOR_COLOR[k] }} />{FACTOR_LABEL[k]} {Math.round(w * 100)}%</span>
                ))}
              </div>
              <DataTable
                rowKey={r => `${r.institution}|${r.program}`}
                rows={result.rows}
                columns={[
                  { key: 'rank', label: '#', sortable: false, render: r => result.rows.indexOf(r) + 1 },
                  { key: 'program', label: 'Department', render: r => (
                    <div><b>{r.program}</b><div className="so-sub">{r.institution} · {r.region}{r.type === 'private' ? ' · private' : ''}</div></div>) },
                  { key: 'score', label: 'Score', align: 'right', render: r => (
                    <div className="so-score" title={r.factors.map(f => `${FACTOR_LABEL[f.factor]}: ${f.points}`).join(' · ')}>
                      <b>{r.score}</b>
                      <div className="so-bar">
                        {r.factors.map(f => <i key={f.factor} style={{ width: `${f.points}%`, background: FACTOR_COLOR[f.factor] }} />)}
                      </div>
                    </div>) },
                  { key: 'employment_rate_pct', label: 'In work after 6 months', align: 'right',
                    render: r => (r.employment_rate_pct != null ? `${r.employment_rate_pct}%` : '—') },
                  { key: 'median_pay_etb_month', label: 'Pay / month', align: 'right',
                    render: r => (r.median_pay_etb_month != null ? `${fmtNum(r.median_pay_etb_month)} ETB` : '—') },
                  { key: 'job_outlook', label: 'Jobs outlook', render: r => (
                    <StatusWord status={r.job_outlook} color={GAP_STATUS_COLOR[r.job_outlook] ?? STATUS.warning} />) },
                  { key: 'applicants_per_place', label: 'Applicants per place', align: 'right',
                    render: r => `${r.applicants_per_place} (${r.competition})` },
                  { key: 'tuition_etb_year', label: 'Fees / year', align: 'right',
                    render: r => (r.tuition_etb_year != null ? `${fmtNum(r.tuition_etb_year)} ETB` : 'cost-sharing') },
                ]}
              />
            </div>
          )}
        </>
      )}

      <style>{`
        .so-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px 18px; margin-top: 16px; align-items: end; }
        .so-form label, .so-form fieldset { display: flex; flex-direction: column; gap: 5px; font-size: 12px; font-weight: 600; color: var(--text-secondary); }
        .so-form fieldset { border: 0; padding: 0; margin: 0; flex-direction: row; flex-wrap: wrap; align-items: center; }
        .so-form legend { width: 100%; margin-bottom: 5px; }
        .so-form input[type=number], .so-form select { border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; font-size: 13.5px; color: var(--navy); background: #fff; }
        .so-pill { flex-direction: row !important; align-items: center; border: 1px solid var(--border); border-radius: 999px; padding: 6px 12px; cursor: pointer; color: var(--navy) !important; margin-right: 6px; }
        .so-pill input { display: none; }
        .so-pill.on { background: var(--navy); border-color: var(--navy); color: #fff !important; }
        .so-hint { font-weight: 400; font-size: 11px; color: var(--text-muted); }
        .so-check { flex-direction: row !important; align-items: center; gap: 8px !important; font-weight: 500 !important; grid-column: 1 / -1; }
        .so-go { justify-self: start; background: var(--navy); color: #fff; border: 0; border-radius: 8px; padding: 10px 18px; font-weight: 600; cursor: pointer; }
        .so-go:disabled { opacity: .6; }
        .so-route { margin-top: 16px; border-left: 4px solid; }
        .so-key { display: flex; flex-wrap: wrap; gap: 14px; font-size: 11.5px; color: var(--text-secondary); margin: 4px 0 10px; }
        .so-key i { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-right: 5px; }
        .so-sub { font-size: 11.5px; color: var(--text-secondary); margin-top: 2px; }
        .so-reason { display: block; min-width: 260px; max-width: 420px; white-space: normal; font-size: 12px; line-height: 1.45; color: var(--text-secondary); }
        .so-score { display: flex; align-items: center; gap: 8px; justify-content: flex-end; }
        .so-bar { display: flex; width: 90px; height: 8px; border-radius: 4px; overflow: hidden; background: #EEF2F7; }
        .so-bar i { display: block; height: 100%; }
      `}</style>
    </div>
  )
}
