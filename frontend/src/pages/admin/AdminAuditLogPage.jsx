import { useMemo, useState } from 'react'

import SectionHeader from '../../components/SectionHeader'
import LoadingSpinner from '../../components/LoadingSpinner'
import ErrorBanner from '../../components/ErrorBanner'
import EmptyState from '../../components/EmptyState'
import DataNote from '../../components/DataNote'
import useFetch from '../../hooks/useFetch'
import { getAuditLog } from '../../api/admin'

// Plain-language names for the logged actions; the code is shown under each.
const ACTION_LABEL = {
  login: 'Signed in', login_failed: 'Failed sign-in', page_view: 'Opened a page', query: 'Searched', report_export: 'Exported a report',
  scenario_run: 'Ran a policy scenario', model_run: 'Re-ran a model', institution_drilldown: 'Opened a university',
  cross_institution_read: 'Viewed another university', cross_institution_grant: 'Granted cross-university access',
  cross_institution_revoke: 'Revoked cross-university access', user_create: 'Created an account',
  user_update: 'Edited an account', user_delete: 'Deleted an account', user_deactivate: 'Deactivated an account',
  user_role_change: 'Changed a role', user_password_reset: 'Reset a password', password_change: 'Changed own password',
  audit_retention: 'Removed old audit rows', scenario_retention: 'Removed old draft scenarios',
}
const ROLE_LABEL = {
  ADMIN: 'Administrator', MOE: 'Ministry of Education', MOL: 'Ministry of Labour and Skills',
  UNIVERSITY: 'University', STUDENT: 'Student', SYSTEM: 'System',
}

/** Merge back-to-back rows with the same actor, action and resource into one. */
function collapse(rows) {
  const out = []
  for (const r of rows) {
    const last = out[out.length - 1]
    if (last && last.actor === r.actor && last.action === r.action && (last.resource || '') === (r.resource || '')) {
      last.count += 1
      last.first_at = r.created_at        // rows arrive newest first
    } else {
      out.push({ ...r, count: 1, first_at: r.created_at })
    }
  }
  return out
}

const browser = ua => (!ua ? null : /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome'
  : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : /curl|python|httpx/i.test(ua) ? 'Script' : 'Other')

/** Security metadata recorded on sign-in rows: session id, address, browser. */
function sessionMeta(row) {
  const p = row.payload || {}
  const bits = [p.session_id && `session ${p.session_id}`, p.ip, browser(p.user_agent)].filter(Boolean)
  return bits.length ? bits.join(' · ') : null
}

const when = iso => iso?.replace('T', ' ').slice(0, 16) ?? '—'

export default function AdminAuditLogPage() {
  const [draft, setDraft] = useState({ actor: '', action: '', resource: '', since: '', until: '' })
  const [query, setQuery] = useState({})
  const [search, setSearch] = useState('')
  const [grouped, setGrouped] = useState(true)
  const { data, loading, error, refetch } = useFetch(
    () => getAuditLog(clean(query)),
    [query.actor, query.action, query.resource, query.since, query.until],
  )
  const rows = useMemo(() => data?.rows ?? [], [data])
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    const hit = !q ? rows : rows.filter(r =>
      `${r.actor} ${r.role || ''} ${ROLE_LABEL[r.role] || ''} ${r.action} ${ACTION_LABEL[r.action] || ''} ${r.resource || ''} ${r.created_at || ''} ${r.payload?.ip || ''} ${r.payload?.session_id || ''}`
        .toLowerCase().includes(q)
    )
    return grouped ? collapse(hit) : hit.map(r => ({ ...r, count: 1, first_at: r.created_at }))
  }, [rows, search, grouped])

  const submit = (e) => {
    e.preventDefault()
    setQuery({ ...draft })
  }

  return (
    <div>
      <SectionHeader
        title="Audit log"
        subtitle="Exports, model runs, scenario actions and user mutations"
      />
      <DataNote tone="info">
        Page views on known dashboard routes, searches, exports, scenario runs, institution drill-downs,
        grants and user changes are logged. Rows older than {data?.retention_days ?? 365} days are removed
        daily, and each removal is itself logged (action <code>audit_retention</code>). Search by actor,
        action, resource or date; filters match text literally.
        {data?.total != null && ` ${data.total.toLocaleString()} matching row(s).`}
      </DataNote>

      <form onSubmit={submit} className="panel" style={{ marginTop: 16, padding: 14, display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
        <label style={lab}>Actor
          <input value={draft.actor} onChange={e => setDraft({ ...draft, actor: e.target.value })} />
        </label>
        <label style={lab}>Action
          <input value={draft.action} onChange={e => setDraft({ ...draft, action: e.target.value })} />
        </label>
        <label style={lab}>Resource
          <input value={draft.resource} onChange={e => setDraft({ ...draft, resource: e.target.value })} />
        </label>
        <label style={lab}>Since
          <input type="date" value={draft.since} onChange={e => setDraft({ ...draft, since: e.target.value })} />
        </label>
        <label style={lab}>Until
          <input type="date" value={draft.until} onChange={e => setDraft({ ...draft, until: e.target.value })} />
        </label>
        <div style={{ display: 'flex', alignItems: 'end' }}>
          <button type="submit">Search API</button>
        </div>
      </form>

      <div style={{ display: 'flex', gap: 16, alignItems: 'end', marginTop: 12, flexWrap: 'wrap' }}>
        <label style={{ ...lab, flex: 1, minWidth: 260 }}>
          Filter this page
          <input
            data-testid="audit-search"
            placeholder="who, role, what (e.g. “exported”), resource or date"
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ width: '100%', marginTop: 4 }}
          />
        </label>
        <label style={{ fontSize: 12.5, color: 'var(--navy)', display: 'flex', gap: 6, alignItems: 'center', paddingBottom: 6 }}>
          <input type="checkbox" checked={grouped} onChange={e => setGrouped(e.target.checked)} />
          Collapse repeated rows
        </label>
      </div>

      {error && <ErrorBanner message={error} onRetry={refetch} />}
      {loading && <LoadingSpinner message="Loading audit log…" height={240} />}

      {data && visible.length === 0 && (
        <EmptyState
          title="No audit rows"
          description={rows.length ? 'Nothing matches this search.' : 'Exports and simulator runs will appear here.'}
        />
      )}

      {visible.length > 0 && (
        <div className="panel" style={{ marginTop: 16, overflowX: 'auto' }}>
          <table data-testid="audit-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: 'left', color: 'var(--text-secondary)' }}>
                <th style={th}>When</th>
                <th style={th}>Who</th>
                <th style={th}>What</th>
                <th style={th}>On</th>
                <th style={{ ...th, textAlign: 'right' }}>Times</th>
              </tr>
            </thead>
            <tbody>
              {visible.map(row => (
                <tr key={row.id} data-testid="audit-row">
                  <td style={td}>
                    {when(row.created_at)}
                    {row.count > 1 && when(row.first_at) !== when(row.created_at) && (
                      <div style={sub}>from {when(row.first_at)}</div>
                    )}
                  </td>
                  <td style={td}>
                    {row.actor}
                    {row.role && <div style={sub}>{ROLE_LABEL[row.role] ?? row.role}</div>}
                  </td>
                  <td style={td}>
                    {ACTION_LABEL[row.action] ?? row.action}
                    {ACTION_LABEL[row.action] && <div style={sub}><code>{row.action}</code></div>}
                  </td>
                  <td style={td}>
                    {row.resource || '—'}
                    {sessionMeta(row) && <div style={sub} title={row.payload?.user_agent}>{sessionMeta(row)}</div>}
                  </td>
                  <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                    {row.count > 1 ? <b>×{row.count}</b> : '1'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function clean(q) {
  const out = {}
  for (const [k, v] of Object.entries(q)) {
    if (v) out[k] = v
  }
  return out
}

const lab = { fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 4 }
const th = { padding: '8px 10px', borderBottom: '1px solid var(--border)', fontWeight: 600, fontSize: 11, textTransform: 'uppercase' }
const td = { padding: '10px', borderBottom: '1px solid var(--border)', verticalAlign: 'top' }
const sub = { fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }
