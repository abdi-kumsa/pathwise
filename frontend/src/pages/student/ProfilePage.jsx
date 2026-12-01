import { useState } from 'react'

import SectionHeader from '../../components/SectionHeader'
import KPICard from '../../components/KPICard'
import LoadingSpinner from '../../components/LoadingSpinner'
import ErrorBanner from '../../components/ErrorBanner'
import DataNote from '../../components/DataNote'
import useFetch from '../../hooks/useFetch'
import { getStudentProfile, updateStudentProfile } from '../../api/student'
import { ecLabel } from '../../config/calendar'
import { REGIONS } from '../../config/regions'

const fmtDate = (iso) => {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
}
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '—')

/**
 * Who the student is (registrar record plus the contact details they may
 * edit), what they study, and the field's eligibility proxy. Identity fields
 * are the student's own record only: the API takes the username from the
 * token and ignores any query parameter.
 */
export default function ProfilePage() {
  const { data, loading, error, refetch } = useFetch(getStudentProfile)
  const [profile, setProfile] = useState(null)
  const shown = profile ?? data
  const elig = shown?.eligibility
  const id = shown?.identity

  return (
    <div>
      <SectionHeader
        title="Your profile"
        subtitle="Who you are, what you study, and the field accessibility used to keep recommendations realistic"
      />
      {error && <ErrorBanner message={error} onRetry={refetch} />}
      {loading && !shown && <LoadingSpinner message="Loading profile…" height={240} />}
      {shown && (
        <>
          {id && <IdentityCard id={id} onSaved={setProfile} />}
          <div className="kpi-grid">
            <KPICard label="Programme" value={shown.program || '—'} delta={shown.field} deltaDirection="neutral" />
            <KPICard label="Department" value={shown.department || '—'}
              delta={shown.department ? (shown.department_source ? 'From the programme name' : shown.program) : 'Not on the seeded SIS record'}
              deltaDirection="neutral" />
            <KPICard label="Institution" value={shown.institution || '—'} delta={shown.enrollment_status} deltaDirection="neutral" />
            <KPICard label="Year of entry" value={shown.enrollment_year || '—'}
              delta={shown.enrollment_year ? ecLabel(shown.enrollment_year) : shown.display_name} deltaDirection="neutral" />
            <KPICard
              label={elig?.label || 'Eligibility'}
              value={elig?.pct != null ? `${elig.pct}%` : '—'}
              delta="Field pass-rate proxy"
              deltaDirection="neutral"
            />
          </div>
          <DataNote tone="simulated">
            {elig?.note}
            {!shown.department ? ' Department is shown as — until an official SIS file carries it.' : ''}
            {' '}The demo student record and every outcome figure on this site are simulated.
          </DataNote>
        </>
      )}
    </div>
  )
}

function IdentityCard({ id, onSaved }) {
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({})
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const canEdit = (id.editable ?? []).length > 0

  const startEdit = () => {
    setForm({ display_name: id.full_name ?? '', email: id.email ?? '', phone: id.phone ?? '', home_region: id.home_region ?? '' })
    setErr(null)
    setEditing(true)
  }

  async function save(e) {
    e.preventDefault()
    setBusy(true)
    setErr(null)
    try {
      const changes = Object.fromEntries(Object.entries(form).filter(([, v]) => v !== ''))
      const fresh = await updateStudentProfile(changes)
      onSaved(fresh)
      setEditing(false)
    } catch (ex) {
      const detail = ex?.response?.data?.detail
      setErr(Array.isArray(detail) ? detail.map(d => d.msg).join(' ') : (detail ?? ex.message))
    } finally {
      setBusy(false)
    }
  }

  const rows = [
    ['Full name', id.full_name],
    ['Username', id.username],
    ['Student ID', id.student_id],
    ['Email', id.email],
    ['Phone', id.phone],
    ['Gender', cap(id.gender)],
    ['Date of birth', fmtDate(id.date_of_birth)],
    ['Home region', id.home_region],
    ['Institution', id.institution],
    ['Programme (department)', id.program ? `${id.program}${id.department ? ` · ${id.department}` : ''}` : null],
    ['Field', id.field],
    ['Year of entry', id.enrollment_year ? `${id.enrollment_year} (${ecLabel(id.enrollment_year)})` : null],
    ['Expected graduation', id.expected_graduation_year
      ? `${id.expected_graduation_year} (${ecLabel(id.expected_graduation_year)}) · ${id.programme_length_years}-year programme`
      : null],
  ]

  return (
    <div className="panel" style={{ marginBottom: 20 }} data-testid="identity-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
        <div>
          <p className="panel-title">Who you are</p>
          <p className="panel-sub" style={{ marginBottom: 10 }}>{id.note}</p>
        </div>
        {canEdit && !editing && (
          <button type="button" className="pf-btn" onClick={startEdit}>Edit contact details</button>
        )}
      </div>

      {!editing ? (
        <dl className="pf-grid">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value || '—'}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <form className="pf-form" onSubmit={save}>
          <label>Full name
            <input required minLength={2} maxLength={120} value={form.display_name}
                   onChange={e => setForm(f => ({ ...f, display_name: e.target.value }))} />
          </label>
          <label>Email
            <input type="email" maxLength={160} value={form.email} placeholder="name@example.et"
                   onChange={e => setForm(f => ({ ...f, email: e.target.value }))} />
          </label>
          <label>Phone
            <input type="tel" maxLength={32} value={form.phone} placeholder="+251 9x xxx xxxx"
                   onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} />
          </label>
          <label>Home region
            <select value={form.home_region} onChange={e => setForm(f => ({ ...f, home_region: e.target.value }))}>
              <option value="">Not given</option>
              {REGIONS.map(r => <option key={r} value={r}>{r}</option>)}
            </select>
          </label>
          <div className="pf-actions">
            <button type="submit" className="pf-btn" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
            <button type="button" className="pf-btn pf-ghost" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
            <span className="pf-hint">Student ID, programme, institution and year of entry are set by the registrar.</span>
          </div>
          {err && <ErrorBanner message={err} />}
        </form>
      )}

      <style>{`
        .pf-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px 24px; margin: 0; }
        .pf-grid dt { font-size: 11.5px; font-weight: 600; color: var(--text-secondary); text-transform: uppercase; letter-spacing: .03em; }
        .pf-grid dd { margin: 2px 0 0; font-size: 14px; color: var(--navy); font-weight: 500; overflow-wrap: anywhere; }
        .pf-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px 18px; align-items: end; }
        .pf-form label { display: flex; flex-direction: column; gap: 5px; font-size: 12px; font-weight: 600; color: var(--text-secondary); }
        .pf-form input, .pf-form select { border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; font-size: 13.5px; color: var(--navy); background: #fff; }
        .pf-actions { grid-column: 1 / -1; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
        .pf-btn { background: var(--navy); color: #fff; border: 0; border-radius: 8px; padding: 8px 14px; font-weight: 600; font-size: 12.5px; cursor: pointer; white-space: nowrap; }
        .pf-btn:disabled { opacity: .6; }
        .pf-ghost { background: transparent; color: var(--navy); border: 1px solid var(--border); }
        .pf-hint { font-size: 11.5px; color: var(--text-muted); }
      `}</style>
    </div>
  )
}
