import { useEffect, useMemo, useState } from 'react'

import SectionHeader from '../components/SectionHeader'
import LoadingSpinner from '../components/LoadingSpinner'
import ErrorBanner from '../components/ErrorBanner'
import DataNote from '../components/DataNote'
import EmptyState from '../components/EmptyState'
import DataTable, { StatusWord } from '../components/DataTable'
import { GAP_STATUS_COLOR } from '../components/GapTable'
import useFetch from '../hooks/useFetch'
import { getAlternatives, getStudentProfile } from '../api/student'
import { SERIES, STATUS } from '../config/chartTheme'
import { FIELD_NAMES, matchField } from '../config/fields'

const DEBOUNCE_MS = 300

export default function EscapeRoutePage() {
  const { data: profile } = useFetch(getStudentProfile)
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [query])

  const names = useMemo(() => {
    const fromApi = (profile?.field ? [profile.field] : [])
    return Array.from(new Set([...FIELD_NAMES, ...fromApi]))
  }, [profile?.field])
  const matched = matchField(debounced, names)
  const noMatch = debounced.trim() !== '' && !matched
  const current = matched || profile?.field || ''
  const { data, loading, error, refetch } = useFetch(
    () => getAlternatives(current),
    [current],
  )
  const rows = (data?.rows ?? []).filter(r => r.rank != null)
  const suggestions = debounced.trim()
    ? names.filter(n => n.toLowerCase().includes(debounced.trim().toLowerCase()))
    : names

  return (
    <div>
      <SectionHeader
        title="Alternative fields"
        subtitle="Ranked on labour demand, expected supply, eligibility and skills fit — not graduate fit classification"
      />
      {error && <ErrorBanner message={error} onRetry={refetch} />}
      <DataNote tone="simulated">
        {data?.method || 'Fit classification does not enter this ranking.'}
        {data?.fit_classification_used === false ? ' Fit classification is not used.' : ''}
      </DataNote>
      <div className="panel" style={{ margin: '16px 0' }}>
        <label htmlFor="alt-field" style={{ fontSize: 13, fontWeight: 600, color: 'var(--navy)' }}>Current field</label>
        <input
          id="alt-field"
          type="search"
          list="alt-field-names"
          value={query}
          autoComplete="off"
          onChange={e => setQuery(e.target.value)}
          placeholder={profile?.field ? `${profile.field} (your field) — type to search another` : 'Type a field, e.g. law'}
          aria-describedby="alt-field-hint"
          style={{
            display: 'block', width: '100%', marginTop: 6, padding: '8px 10px',
            border: '1px solid var(--border)', borderRadius: 8,
          }}
        />
        <datalist id="alt-field-names">
          {suggestions.map(n => <option key={n} value={n} />)}
        </datalist>
        <p id="alt-field-hint" style={{ fontSize: 12, color: 'var(--text-muted)', margin: '6px 0 0' }}>
          {noMatch
            ? <span role="status" data-testid="no-field-match">No field matches &ldquo;{debounced.trim()}&rdquo;. Try one of: {names.join(', ')}.</span>
            : matched
              ? <>Comparing against <b>{matched}</b>. The other seven fields are ranked below.</>
              : <>Part of a name is enough (&ldquo;eng&rdquo;, &ldquo;health&rdquo;). Leave empty for your own field{profile?.field ? ` (${profile.field})` : ''}.</>}
        </p>
      </div>
      {loading && <LoadingSpinner message="Ranking alternatives…" height={240} />}
      {!noMatch && data && rows.length === 0 && (
        <EmptyState title="No alternatives" description="No ranked fields for this starting programme." />
      )}
      {!noMatch && rows.length > 0 && (
        <div className="panel" data-testid="alternatives-table">
          <p className="panel-title">Fields ranked for a student in {current || 'your field'}</p>
          <p className="panel-sub">Score out of 100 from the four published weights; status and severity are the Model 3 gap for the field.</p>
          <DataTable
            rowKey="field"
            rows={rows}
            searchable
            rowProps={() => ({ 'data-testid': 'alternative-row' })}
            columns={[
              { key: 'rank', label: '#', align: 'right', width: 48 },
              { key: 'field', label: 'Field', render: r => <b>{r.field}</b> },
              { key: 'score', label: 'Score', align: 'right', render: r => <span style={{ color: SERIES[0], fontWeight: 600 }}>{r.score}</span> },
              { key: 'status', label: 'Status', render: r => <StatusWord status={r.status} color={GAP_STATUS_COLOR[r.status] ?? STATUS.warning} /> },
              { key: 'severity', label: 'Severity', align: 'right', render: r => `Q${r.severity}` },
              { key: 'factors', label: 'Factors (weight → points)', sortable: false, render: r => (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {(r.factors || []).map(f => (
                    <span key={f.factor} data-testid="factor" style={{
                      fontSize: 11.5, padding: '3px 7px', borderRadius: 8, background: 'var(--page)', whiteSpace: 'nowrap',
                    }}>
                      {f.factor} {(f.weight * 100).toFixed(0)}% → {f.contribution}
                    </span>
                  ))}
                </div>
              ) },
            ]}
          />
        </div>
      )}
      {data && (
        <p style={{ fontSize: 12, color: STATUS.good, marginTop: 8 }}>
          Ranking factors: {(data.ranking_factors || []).join(', ')}. Simulated Ethiopian data.
        </p>
      )}
    </div>
  )
}
