import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend,
} from 'recharts'

import SectionHeader from '../../components/SectionHeader'
import KPICard from '../../components/KPICard'
import LoadingSpinner from '../../components/LoadingSpinner'
import ErrorBanner from '../../components/ErrorBanner'
import DataNote from '../../components/DataNote'
import DataTable, { StatusWord } from '../../components/DataTable'
import useFetch from '../../hooks/useFetch'
import { getPlatformHealth, getMetrics, getModelRegistry } from '../../api/admin'
import { STATUS, axisProps, gridProps, tooltipProps, fmtNum } from '../../config/chartTheme'

/**
 * Platform health — is the platform up, how fast does it answer, and are the
 * models loaded. Written for a non-technical viewer: every figure has a plain
 * label, and the technical detail (percentiles, routes) sits below it.
 *
 * Request figures come from /api/admin/metrics, measured in memory inside the
 * API process since it last started, refreshed every 15 seconds.
 */
const ROLE_CARDS = [
  { role: 'Student', to: '/student/profile',
    blurb: 'Eligibility, the jobs outlook for a field, and where it has room.' },
  { role: 'Ministry of Labour and Skills', to: '/mol/overview',
    blurb: 'The labour market today, where demand is heading, where skills fall short.' },
  { role: 'Ministry of Education', to: '/moe/gap',
    blurb: 'Where demand outruns graduates, which fields to grow first, which regions are misaligned.' },
  { role: 'University', to: '/university/overview',
    blurb: 'Which programmes are healthy, how many will apply, where applicants drop out.' },
]

const AREA_LABEL = {
  admin: 'Administration', auth: 'Sign-in', health: 'Health check', model1: 'Model 1 · student demand',
  model2: 'Model 2 · labour demand', model3: 'Model 3 · supply and gap', careers: 'Career explorer',
  labour: 'Labour market', education: 'Education', institution: 'Universities', student: 'Student',
  users: 'Accounts', methodology: 'Methodology', ahp: 'AHP weights', search: 'Search',
  monitoring: 'Model monitoring', unmatched: 'Unknown addresses', root: 'Root',
}
const CODE_LABEL = { '2xx': 'Answered', '3xx': 'Redirected', '4xx': 'Refused or not found', '5xx': 'Server error' }
const CODE_COLOR = { '2xx': STATUS.good, '3xx': '#2a78d6', '4xx': STATUS.warning, '5xx': STATUS.critical }
const WINDOWS = [{ m: 15, label: '15 min' }, { m: 60, label: '1 hour' }, { m: 1440, label: '24 hours' }]

const ms = v => (v == null ? '—' : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`)
const localMinute = t => new Date(t * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const since = iso => {
  if (!iso) return '—'
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  return s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`
}

function Meter({ label, value, max = 100, unit = '%', note }) {
  const pct = value == null ? 0 : Math.min(100, (value / max) * 100)
  const color = pct >= 85 ? STATUS.critical : pct >= 65 ? STATUS.warning : STATUS.good
  return (
    <div className="ph-meter">
      <div className="ph-meter-top">
        <span>{label}</span>
        <b>{value == null ? 'not available' : `${fmtNum(value)}${unit}`}</b>
      </div>
      <div className="ph-meter-track"><i style={{ width: `${pct}%`, background: color }} /></div>
      {note && <p className="ph-meter-note">{note}</p>}
    </div>
  )
}

export default function AdminOverviewPage() {
  const [minutes, setMinutes] = useState(60)
  const health = useFetch(getPlatformHealth)
  const reg = useFetch(getModelRegistry)
  const met = useFetch(() => getMetrics(minutes), [minutes])
  const { refetch: refetchMetrics } = met

  useEffect(() => {
    const id = setInterval(refetchMetrics, 15000)
    return () => clearInterval(id)
  }, [refetchMetrics])

  const data = health.data
  const m = met.data
  const r = reg.data
  const apiOk = data?.api_status === 'ok' || data?.status === 'ok'
  const overall = m?.overall ?? {}

  const perMinute = (m?.per_minute ?? []).map(p => ({ ...p, label: localMinute(p.t), ok: p.requests - p.errors }))
  const byArea = (m?.by_group ?? []).map(g => ({ ...g, area: AREA_LABEL[g.group] ?? g.group }))
  const codes = Object.entries(m?.status_mix ?? {}).filter(([, n]) => n > 0)
    .map(([k, n]) => ({ key: k, name: CODE_LABEL[k], value: n }))

  return (
    <div>
      <SectionHeader
        title="Platform health"
        subtitle="Is the platform up, how fast it answers, and which models are loaded"
      />

      <DataNote tone="simulated">
        Speed and error figures are measured inside the API since it last started
        ({data?.uptime ?? '—'} ago) and refresh every 15 seconds. Figures elsewhere on the
        console remain simulated until official files replace them.
      </DataNote>

      {health.error && <ErrorBanner message={health.error} onRetry={health.refetch} />}
      {health.loading && !data && <LoadingSpinner message="Loading platform status…" height={280} />}

      {data && (
        <div className="kpi-grid" style={{ marginTop: 16 }}>
          <KPICard label="Platform" value={apiOk ? 'Running' : 'Degraded'}
            delta={`up ${data.uptime || '—'}`} deltaDirection={apiOk ? 'up' : 'down'} />
          <KPICard label="Models loaded"
            value={r ? `${r.loaded} of ${r.total}` : `${data.models_loaded} of ${data.models_total}`}
            delta={r && r.loaded === r.total ? 'all in memory, ready to answer' : 'the rest load on first use'}
            deltaDirection={r && r.loaded === r.total ? 'up' : 'neutral'} />
          <KPICard label="Typical response" value={ms(overall.p50_ms)}
            delta={`95% of requests within ${ms(overall.p95_ms)}`} />
          <KPICard label="Requests answered" value={fmtNum(overall.requests ?? 0)}
            delta={m ? `${m.requests_per_minute} per minute · last ${WINDOWS.find(w => w.m === minutes)?.label}` : ''} />
          <KPICard label="Server errors" value={m ? `${m.server_error_rate_pct}%` : '—'}
            delta={m ? `${m.status_mix['4xx']} refused or not found (${m.error_rate_pct}% incl. these)` : ''}
            deltaDirection={m && m.server_error_rate_pct === 0 ? 'up' : 'down'} />
          <KPICard label="Accounts" value={data.users?.total ?? '—'}
            delta={`${data.users?.active ?? 0} active`} />
        </div>
      )}

      {/* ── models ─────────────────────────────────────────────────────────── */}
      <div className="panel" style={{ margin: '20px 0' }}>
        <div className="ph-head">
          <div>
            <p className="panel-title">Models in use</p>
            <p className="panel-sub">
              Fitted from the data tables and kept in memory, so dashboards answer without refitting.
              Accuracy is measured by testing each model on past years it did not see.
            </p>
          </div>
          <Link to="/admin/monitoring" className="ph-link">Model monitoring →</Link>
        </div>
        {reg.error && <ErrorBanner message={reg.error} onRetry={reg.refetch} />}
        {r && (
          <DataTable
            rowKey="id"
            rows={r.models}
            columns={[
              { key: 'name', label: 'Model', render: x => (
                <div><b className="ph-model">{x.name}</b><div className="ph-predicts">{x.predicts}</div></div>) },
              { key: 'status', label: 'Status', render: x => (
                <StatusWord color={x.status === 'loaded' ? STATUS.good : x.status === 'warming' ? STATUS.warning : '#94A3B8'}>
                  {x.status === 'loaded' ? 'Loaded' : x.status === 'warming' ? 'Loads on first use' : 'Not configured'}
                </StatusWord>) },
              { key: 'method_1y', label: 'Method (1 year ahead)', render: x => x.method_1y
                ?? (x.rules ? `${x.rules.length} rules, in order` : x.criteria ? `${x.criteria} criteria` : 'rules') },
              { key: 'error_reduction_vs_naive_pct', label: 'Better than “same as last year”', align: 'right',
                title: 'Reduction in backtest error against repeating last year’s value',
                render: x => x.error_reduction_vs_naive_pct == null ? '—'
                  : x.error_reduction_vs_naive_pct === 0 ? 'baseline wins' : `${x.error_reduction_vs_naive_pct}%` },
              { key: 'interval_coverage_pct', label: 'Range holds the actual', align: 'right',
                title: 'Share of backtest years where the actual fell inside the 90% range',
                render: x => x.interval_coverage_pct == null ? '—' : `${x.interval_coverage_pct}%` },
              { key: 'series', label: 'Series', align: 'right', render: x => x.series ?? '—' },
              { key: 'fitted_at', label: 'Fitted', render: x => since(x.fitted_at) },
            ]}
          />
        )}
        {r && <p className="ph-foot">{r.note}</p>}
      </div>

      {/* ── traffic ────────────────────────────────────────────────────────── */}
      <div className="ph-window" role="group" aria-label="Time window">
        <span>Traffic over the last</span>
        {WINDOWS.map(w => (
          <button key={w.m} type="button" className={w.m === minutes ? 'on' : ''} onClick={() => setMinutes(w.m)}>
            {w.label}
          </button>
        ))}
      </div>

      {met.error && <ErrorBanner message={met.error} onRetry={met.refetch} />}
      {m && (
        <>
          <div className="ph-grid">
            <div className="panel">
              <p className="panel-title">Requests per minute</p>
              <p className="panel-sub">Answered in green; refused, not found or failed in amber</p>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={perMinute} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="label" {...axisProps} minTickGap={28} />
                  <YAxis {...axisProps} allowDecimals={false} />
                  <Tooltip {...tooltipProps} />
                  <Bar dataKey="ok" name="Answered" stackId="a" fill={STATUS.good} />
                  <Bar dataKey="errors" name="Refused or failed" stackId="a" fill={STATUS.warning} radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="panel">
              <p className="panel-title">How requests ended</p>
              <p className="panel-sub">{fmtNum(overall.requests ?? 0)} requests in the window</p>
              <ResponsiveContainer width="100%" height={220}>
                <PieChart>
                  <Pie data={codes} dataKey="value" nameKey="name" innerRadius={52} outerRadius={80}
                       paddingAngle={codes.length > 1 ? 2 : 0} stroke="#fff">
                    {codes.map(c => <Cell key={c.key} fill={CODE_COLOR[c.key]} />)}
                  </Pie>
                  <Tooltip {...tooltipProps} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
              <p className="ph-sub-title">Errors by kind</p>
              {(m.errors_by_kind ?? []).length === 0 ? (
                <p className="ph-meter-note">No refused or failed requests in this window.</p>
              ) : (
                <ul className="ph-errors">
                  {m.errors_by_kind.map(e => (
                    <li key={e.code}><span><code>{e.code}</code> {e.kind}</span><b>{fmtNum(e.count)}</b></li>
                  ))}
                </ul>
              )}
              <p className="ph-meter-note">
                Slower than {m.slow_threshold_ms / 1000} s (timeout risk): <b>{fmtNum(m.slow_requests ?? 0)}</b>
              </p>
            </div>
          </div>

          <div className="ph-grid">
            <div className="panel">
              <p className="panel-title">Response time by area</p>
              <p className="panel-sub">Typical (median) and slow (95th percentile) response, in milliseconds</p>
              <ResponsiveContainer width="100%" height={Math.max(180, byArea.length * 34 + 40)}>
                <BarChart data={byArea} layout="vertical" margin={{ top: 4, right: 16, bottom: 0, left: 8 }}>
                  <CartesianGrid {...gridProps} horizontal={false} vertical />
                  <XAxis type="number" {...axisProps} />
                  <YAxis type="category" dataKey="area" {...axisProps} width={170} />
                  <Tooltip {...tooltipProps} formatter={(v, n) => [ms(v), n]} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="p50_ms" name="Typical" fill="#2a78d6" radius={[0, 3, 3, 0]} />
                  <Bar dataKey="p95_ms" name="Slow (95%)" fill="#eb6834" radius={[0, 3, 3, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="panel">
              <p className="panel-title">Server load</p>
              <p className="panel-sub">The API process, read live</p>
              <Meter label="CPU (share of one core)" value={m.process.cpu_pct}
                     max={100} note={m.process.cpu_cores ? `${m.process.cpu_cores} cores available` : null} />
              <Meter label="System memory in use" value={m.process.system_used_pct}
                     note={m.process.system_total_mb ? `of ${fmtNum(m.process.system_total_mb)} MB` : null} />
              <Meter label="API memory" value={m.process.process_rss_mb} unit=" MB"
                     max={m.process.system_total_mb || 1024} />
              {m.process.load_1m != null && (
                <p className="ph-meter-note">Load average (1 min): {m.process.load_1m}</p>
              )}
            </div>
          </div>

          <div className="panel" style={{ margin: '20px 0' }}>
            <p className="panel-title">Slowest addresses</p>
            <p className="panel-sub">Where to look first if the platform feels slow</p>
            <DataTable
              rowKey="route"
              rows={m.slowest_routes}
              defaultSort={{ key: 'p95_ms', dir: 'desc' }}
              columns={[
                { key: 'route', label: 'Address', render: x => <code className="ph-code">{x.route}</code> },
                { key: 'requests', label: 'Requests', align: 'right' },
                { key: 'p50_ms', label: 'Typical', align: 'right', render: x => ms(x.p50_ms) },
                { key: 'p95_ms', label: '95%', align: 'right', render: x => ms(x.p95_ms) },
                { key: 'p99_ms', label: '99%', align: 'right', render: x => ms(x.p99_ms) },
                { key: 'max_ms', label: 'Slowest', align: 'right', render: x => ms(x.max_ms) },
              ]}
            />
          </div>
        </>
      )}

      <div className="panel">
        <p className="panel-title">Role views</p>
        <p className="panel-sub">As an administrator you can open any role&apos;s dashboard directly</p>
        <div className="ao-roles">
          {ROLE_CARDS.map(c => (
            <Link key={c.role} to={c.to} className="ao-role">
              <p className="ao-role-name">{c.role}</p>
              <p className="ao-role-blurb">{c.blurb}</p>
            </Link>
          ))}
        </div>
      </div>

      <style>{`
        .ph-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 8px; }
        .ph-link { font-size: 12.5px; font-weight: 600; color: var(--blue, #2563EB); text-decoration: none; white-space: nowrap; }
        .ph-model { font-size: 13px; color: var(--navy); }
        .ph-predicts { font-size: 11.5px; color: var(--text-secondary); margin-top: 2px; }
        .ph-foot { font-size: 11.5px; color: var(--text-secondary); margin-top: 10px; }
        .ph-window { display: flex; align-items: center; gap: 6px; margin: 4px 0 12px; font-size: 12.5px; color: var(--text-secondary); }
        .ph-window button {
          border: 1px solid var(--border); background: #fff; border-radius: 999px; padding: 4px 11px;
          font-size: 12px; color: var(--navy); cursor: pointer;
        }
        .ph-window button.on { background: var(--navy); border-color: var(--navy); color: #fff; }
        .ph-grid { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr); gap: 16px; margin-bottom: 16px; }
        @media (max-width: 1000px) { .ph-grid { grid-template-columns: 1fr; } }
        .ph-meter { margin: 14px 0; }
        .ph-meter-top { display: flex; justify-content: space-between; font-size: 12.5px; color: var(--navy); }
        .ph-meter-track { height: 8px; border-radius: 99px; background: #EEF2F7; margin-top: 6px; overflow: hidden; }
        .ph-meter-track i { display: block; height: 100%; border-radius: 99px; }
        .ph-meter-note { font-size: 11.5px; color: var(--text-secondary); margin-top: 4px; }
        .ph-code { font-size: 12px; color: var(--navy); }
        .ph-sub-title { font-size: 12.5px; font-weight: 600; color: var(--navy); margin-top: 8px; }
        .ph-errors { list-style: none; margin: 6px 0; padding: 0; font-size: 12.5px; }
        .ph-errors li { display: flex; justify-content: space-between; padding: 4px 0; border-bottom: 1px solid var(--border); color: var(--navy); }
        .ph-errors code { font-size: 11.5px; color: var(--text-secondary); margin-right: 4px; }
        .ao-roles { display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 12px; }
        .ao-role {
          display: block; text-decoration: none; border: 1px solid var(--border); border-left-width: 3px;
          border-radius: 10px; padding: 13px 15px; background: #FCFDFE; transition: box-shadow .15s ease;
        }
        .ao-role:hover { box-shadow: 0 4px 14px rgba(15,23,42,0.07); }
        .ao-role-name { font-size: 13.5px; font-weight: 600; color: var(--navy); }
        .ao-role-blurb { font-size: 12px; color: var(--text-secondary); margin-top: 4px; line-height: 1.5; }
      `}</style>
    </div>
  )
}
