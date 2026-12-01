/**
 * December 2026 review — Ministry of Labour and Skills pages (M1–M4).
 * The new blocks render from the extended payloads and say they are estimates.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'

vi.mock('recharts', () => {
  const Pass = ({ children }) => <>{children}</>
  const Null = () => null
  return {
    ResponsiveContainer: Pass,
    BarChart: Pass, LineChart: Pass,
    Bar: Pass, Line: Null, Cell: Null, LabelList: Null,
    XAxis: Null, YAxis: Null, CartesianGrid: Null,
    Tooltip: Null, Legend: Null,
  }
})

vi.mock('../api/roles', () => ({
  getFormalInformal: vi.fn(),
  getPublicPipeline: vi.fn(),
  getFdiPipeline: vi.fn(),
  getMigration: vi.fn(),
}))

import { getFormalInformal, getPublicPipeline, getFdiPipeline, getMigration } from '../api/roles'
import FormalInformalPage from '../pages/mol/FormalInformalPage'
import PublicHiringPage from '../pages/mol/PublicHiringPage'
import FdiPipelinePage from '../pages/mol/FdiPipelinePage'
import MigrationPage from '../pages/mol/MigrationPage'

beforeEach(() => vi.clearAllMocks())

const period = (p, kind, f = 1000) => ({
  period: p, kind,
  formal_wage_employment: f, informal_employment: 5 * f, self_employment: 3 * f, underemployment: f,
  total_employment: 10 * f,
  share_formal: 0.1, share_informal: 0.5, share_self_employment: 0.3, share_underemployment: 0.1,
})

describe('M1 formal vs informal work in people', () => {
  it('shows KPI counts with shares, the weighted-share method and the region table', async () => {
    getFormalInformal.mockResolvedValue({
      caveat: 'Simulated structure.', not_from_job_board: true, n: 1,
      rows: [{ region: 'Oromia', sector: 'Agriculture', period: 2027, share_formal: 0.1 }],
      latest_year: 2026,
      national: [period(2025, 'actual', 900), period(2026, 'actual', 1000), period(2027, 'forecast', 1050)],
      by_region: [{ region: 'Oromia', ...period(2026, 'actual', 600) }, { region: 'Amhara', ...period(2026, 'actual', 400) }],
      shares_method: 'Population-weighted: national count divided by the national total.',
    })
    render(<FormalInformalPage />)
    await waitFor(() => expect(screen.getByTestId('absorption-kpis')).toBeInTheDocument())
    expect(screen.getByText('Formal wage · 2026 (2018 E.C.)')).toBeInTheDocument()
    expect(screen.getAllByText('1,000').length).toBeGreaterThan(0)
    expect(screen.getAllByText('10.0% of 10K people')).toHaveLength(2)   // formal and underemployment both 10%
    expect(screen.getByText(/Population-weighted/)).toBeInTheDocument()
    expect(screen.getByText(/1 forecast period/)).toBeInTheDocument()
    const table = screen.getByTestId('absorption-by-region')
    expect(table).toHaveTextContent('Oromia')
    expect(table).toHaveTextContent('3,000')   // Oromia informal = 5 x 600
  })
})

describe('M2 public and private sector hiring', () => {
  it('names both sectors, the combined figure, the definitions and the estimate rule', async () => {
    getPublicPipeline.mockResolvedValue({
      n: 2,
      rows: [
        { region: 'Oromia', year: 2026, civil_service_hiring_plan: 100, megaproject_staffing_demand: 50, hiring_policy_state: 'expansion', freeze: false, public_sector_hiring: 150, private_sector_hiring: 850, combined_hiring: 1000 },
        { region: 'Amhara', year: 2026, civil_service_hiring_plan: 60, megaproject_staffing_demand: 0, hiring_policy_state: 'freeze', freeze: true, public_sector_hiring: 60, private_sector_hiring: 240, combined_hiring: 300 },
      ],
      latest_year: 2026,
      national: [{ year: 2026, civil_service_hiring_plan: 160, megaproject_staffing_demand: 50, public_sector_hiring: 210, private_sector_hiring: 1090, combined_hiring: 1300, private_share_pct: 83.8, freeze: true }],
      by_region: [
        { region: 'Oromia', public_sector_hiring: 150, private_sector_hiring: 850, combined_hiring: 1000, private_share_pct: 85, hiring_policy_state: 'expansion', freeze: false },
        { region: 'Amhara', public_sector_hiring: 60, private_sector_hiring: 240, combined_hiring: 300, private_share_pct: 80, hiring_policy_state: 'freeze', freeze: true },
      ],
      definitions: {
        public_sector_hiring: 'civil-service hiring plan + mega-project staffing demand',
        private_sector_hiring: 'jobs created in private sectors; a simulated estimate',
        combined_hiring: 'public + private',
      },
      estimate_note: 'Private-sector hiring = jobs created in five sectors plus 30% of health and education.',
    })
    render(<PublicHiringPage />)
    await waitFor(() => expect(screen.getByText('Public and private sector hiring')).toBeInTheDocument())
    expect(screen.getByText(/public 210, private 1,090, combined 1,300/)).toBeInTheDocument()
    expect(screen.getByText(/Estimate: Private-sector hiring/)).toBeInTheDocument()
    const table = screen.getByTestId('hiring-by-region')
    expect(table).toHaveTextContent('Private (estimate)')
    expect(table).toHaveTextContent('85.0%')
    expect(screen.getByText('Freeze flag by year')).toBeInTheDocument()
    expect(screen.getAllByText('freeze').length).toBeGreaterThan(0)
  })
})

describe('M3 expected employment by region as values', () => {
  it('prints the value on each region tile, a legend and a bar chart panel', async () => {
    getFdiPipeline.mockResolvedValue({
      n: 2,
      rows: [
        { region: 'Oromia', year: 2026, industrial_park: 'Adama Industrial Park', expected_employment: 11700, opening_year: false },
        { region: 'Sidama', year: 2026, industrial_park: 'Hawassa Industrial Park', expected_employment: 23500, opening_year: true },
      ],
      latest_year: 2026,
      total_expected_employment: 35200,
      by_region: [
        { region: 'Sidama', expected_employment: 23500, share_pct: 66.8, park_count: 1, parks: ['Hawassa Industrial Park'] },
        { region: 'Oromia', expected_employment: 11700, share_pct: 33.2, park_count: 1, parks: ['Adama Industrial Park'] },
      ],
    })
    render(<FdiPipelinePage />)
    await waitFor(() => expect(screen.getByTestId('fdi-region-bars')).toBeInTheDocument())
    expect(screen.getByTestId('region-value-Sidama')).toHaveTextContent('23.5K')
    expect(screen.getByTestId('region-value-Oromia')).toHaveTextContent('11.7K')
    expect(screen.getByTestId('region-value-Afar')).toHaveTextContent('—')
    expect(screen.getByLabelText('Colour bins, jobs')).toHaveTextContent('and above')
    expect(screen.getByText(/35,200 in total across 2 regions/)).toBeInTheDocument()
    expect(screen.getByText('Park opening years')).toBeInTheDocument()
  })
})

describe('M4 migration by sector', () => {
  const payload = {
    available: true, as_of: 2026,
    note: 'Simulated.',
    rows: [
      { region: 'Addis Ababa', year: 2026, skilled_emigration_count: 2250, return_migration_count: 4245, largest_brain_drain_sector: 'ICT', largest_brain_drain_count: 499, largest_brain_drain_share_pct: 22.2 },
    ],
    series: [{ region: 'Addis Ababa', year: 2026, skilled_emigration_count: 2250, return_migration_count: 4245 }],
    by_sector: {
      available: true, year: 2026,
      emigration: [
        { sector: 'Health', skilled_emigration_count: 3645, share_pct: 26.2 },
        { sector: 'ICT', skilled_emigration_count: 2132, share_pct: 15.3 },
      ],
      returnees: [
        { sector: 'Agriculture', returnee_employment_count: 32195, returnee_investment_etb: 6059334177, share_pct: 29.8, investment_share_pct: 38.1 },
      ],
      series: [],
      top_sector_by_region: { 'Addis Ababa': { sector: 'ICT', skilled_emigration_count: 499, share_pct: 22.2 } },
      estimate_note: 'Skilled emigration split: health 27%, education 15%.',
    },
  }

  it('shows the brain-drain and returnee panels, marked as estimates, and the regional column', async () => {
    getMigration.mockResolvedValue(payload)
    render(<MigrationPage />)
    await waitFor(() => expect(screen.getByTestId('brain-drain-by-sector')).toBeInTheDocument())
    expect(screen.getByText(/Health loses the most: 3,645 people, 26.2% of skilled emigration/)).toBeInTheDocument()
    expect(screen.getByTestId('returnees-by-sector')).toBeInTheDocument()
    expect(screen.getAllByText(/Estimate: Skilled emigration split/)).toHaveLength(2)
    const table = screen.getByTestId('migration-flow')
    expect(table).toHaveTextContent('Largest brain-drain sector')
    expect(table).toHaveTextContent('ICT (22%)')
  })

  it('omits the sector panels rather than inventing them when the split is unavailable', async () => {
    getMigration.mockResolvedValue({ ...payload, by_sector: { available: false, reason: 'No migration_sector table on the request path.' } })
    render(<MigrationPage />)
    await waitFor(() => expect(screen.getByTestId('migration-flow')).toBeInTheDocument())
    expect(screen.queryByTestId('brain-drain-by-sector')).toBeNull()
    expect(screen.getByText(/No sector split of migration is on the request path/)).toBeInTheDocument()
  })
})
