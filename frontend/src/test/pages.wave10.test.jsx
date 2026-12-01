/**
 * Wave 10 — student personalization and named visualizations.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('recharts', () => {
  const Pass = ({ children }) => <>{children}</>
  const Null = () => null
  return {
    ResponsiveContainer: Pass,
    BarChart: Pass, LineChart: Pass, AreaChart: Pass, ScatterChart: Pass,
    Scatter: Null, ZAxis: Null,
    Bar: Null, Line: Null, Area: Null,
    XAxis: Null, YAxis: Null, CartesianGrid: Null,
    Tooltip: Null, Legend: Null, Cell: Null, ReferenceLine: Null,
  }
})

vi.mock('../api/student', () => ({
  getFieldAlignment: vi.fn(),
  getSupplyDemandGap: vi.fn(),
  getStudentProfile: vi.fn(),
  getPathways: vi.fn(),
  getPathwayEstimate: vi.fn(),
  updateStudentProfile: vi.fn(),
}))

vi.mock('../api/admin', () => ({
  getFeatureImportance: vi.fn(),
  getPriorityTiers: vi.fn(),
  getModelComparison: vi.fn(),
  getExpertValidations: vi.fn(),
  getAhpWeights: vi.fn(),
  postAhpWeights: vi.fn(),
  postExpertValidation: vi.fn(),
}))

import { getFieldAlignment, getSupplyDemandGap, getStudentProfile, getPathways } from '../api/student'
import {
  getFeatureImportance, getPriorityTiers, getModelComparison,
  getExpertValidations, getAhpWeights,
} from '../api/admin'
import FieldAlignmentPage from '../pages/student/FieldAlignmentPage'
import SupplyDemandGapPage from '../pages/student/SupplyDemandGapPage'
import ProfilePage from '../pages/student/ProfilePage'
import PathwayMapPage from '../pages/student/PathwayMapPage'
import AdminMethodologyPage from '../pages/admin/AdminMethodologyPage'

beforeEach(() => vi.clearAllMocks())

describe('W.STU.04 own-field highlight', () => {
  it('highlights the signed-in field and keeps national #1 as comparison', async () => {
    getFieldAlignment.mockResolvedValue({
      field: 'Health Sciences',
      method: 'Four-factor alignment.',
      weights: { labour_demand: 0.4 },
      rows: [
        {
          rank: 1, field: 'Engineering & Technology', score: 90, status: 'shortage',
          severity: 4, labour_demand: 1000, expected_graduates: 400, is_own_field: false,
          factors: [{ factor: 'labour_demand', weight: 0.4, contribution: 36 }],
        },
        {
          rank: 2, field: 'Health Sciences', score: 70, status: 'balanced',
          severity: 1, labour_demand: 500, expected_graduates: 480, is_own_field: true,
          factors: [{ factor: 'labour_demand', weight: 0.4, contribution: 28 }],
        },
      ],
    })
    render(<FieldAlignmentPage />)
    await waitFor(() => expect(screen.getByTestId('own-field')).toBeInTheDocument())
    expect(screen.getByTestId('own-field').textContent).toMatch(/Health Sciences/)
    expect(screen.getByTestId('own-field').textContent).toMatch(/your field/)
    expect(screen.getByText(/National #1/)).toBeInTheDocument()
    expect(screen.getAllByText(/Engineering & Technology/).length).toBeGreaterThan(0)
  })
})

describe('W.STU.05 own-field gap highlight', () => {
  it('marks the JWT field on the gap list', async () => {
    getSupplyDemandGap.mockResolvedValue({
      field: 'Health Sciences',
      rows: [
        { field: 'Engineering & Technology', signed_gap: 200, status: 'shortage', severity: 3, is_own_field: false },
        { field: 'Health Sciences', signed_gap: -40, status: 'balanced', severity: 1, is_own_field: true },
      ],
    })
    render(<SupplyDemandGapPage />)
    await waitFor(() => expect(screen.getByTestId('own-field')).toBeInTheDocument())
    expect(screen.getByTestId('own-field').textContent).toMatch(/Health Sciences/)
    expect(screen.getByTestId('own-field').textContent).toMatch(/your field/)
  })
})

describe('W.STU.01 department honesty', () => {
  it('shows an em dash when department is missing', async () => {
    getStudentProfile.mockResolvedValue({
      program: 'BSc Civil Engineering',
      department: null,
      institution: 'Addis Ababa University',
      enrollment_year: 2024,
      eligibility: { label: 'Eligibility', pct: 62, note: 'Pass-rate proxy.' },
    })
    render(<ProfilePage />)
    await waitFor(() => expect(screen.getByText('Department')).toBeInTheDocument())
    expect(screen.getByText('Not on the seeded SIS record')).toBeInTheDocument()
    expect(screen.getByText(/Department is shown as/)).toBeInTheDocument()
  })
})

describe('W.STU.08 pathway graph', () => {
  it('renders an SVG graph from programs, occupations and edges', async () => {
    getPathways.mockResolvedValue({
      note: 'Simulated join backbone.',
      programs: [{ program: 'BSc Civil Engineering', field: 'Engineering & Technology' }],
      occupations: [{ occupation: 'Civil engineer', field: 'Engineering & Technology' }],
      edges: [{ source: 'BSc Civil Engineering', target: 'Civil engineer', sector: 'Construction' }],
    })
    render(<PathwayMapPage />)
    await waitFor(() => expect(screen.getByTestId('pathway-graph')).toBeInTheDocument())
    expect(screen.getByLabelText(/pathway graph/i)).toBeInTheDocument()
    expect(screen.getByText('BSc Civil Engineering')).toBeInTheDocument()
    expect(screen.getByText('Civil engineer')).toBeInTheDocument()
  })
})

describe('W.ADM.04 unused DOC1 columns', () => {
  it('notes unused_by_learner and does not claim SHAP on Ethiopia OLS', async () => {
    getFeatureImportance.mockResolvedValue({
      panels: ['learned_importance', 'collection_priority'],
      never_merged: true,
      unused_by_learner: [{ model: 'M1', column: 'exam_score_mean', unused_by_learner: true }],
      learned_importance: {
        placement: { rows: [{ feature: 'internships', importance: 0.12 }] },
        model1: { rows: [{ feature: 'enrollment_lag_1y', importance: 0.4 }] },
        model2: { rows: [{ feature: 'employment_lag_1y', importance: 0.3 }] },
      },
      collection_priority: [{ id: 'M1.C1', name: 'Enrolment history', collection_priority: 12 }],
    })
    getPriorityTiers.mockResolvedValue({ model1: [], model2: [] })
    getModelComparison.mockResolvedValue({
      validation: 'grouped chronological holdout',
      targets: [
        { id: 'M2.employment_demand', target: 'employment_level', candidates: ['ols_lags'] },
        { id: 'M2.employment_growth', target: 'employment_growth_pct', candidates: ['ols_lags'] },
        { id: 'M2.vacancies', target: 'vacancy_count', candidates: ['ols_lags'] },
        { id: 'M2.occupational_demand', target: 'occupational_demand', candidates: ['ols_lags'] },
        { id: 'M2.skill_shortages', target: 'skill_shortage_index', candidates: ['ols_lags'] },
      ],
    })
    getExpertValidations.mockResolvedValue({ expert_domains: ['higher_education'], rows: [] })
    getAhpWeights.mockResolvedValue({ weights: null })

    render(<AdminMethodologyPage />)
    await waitFor(() => expect(screen.getByTestId('unused-features')).toBeInTheDocument())
    expect(screen.getByTestId('unused-features').textContent).toMatch(/unused_by_learner/)
    expect(screen.getByTestId('learned_importance').textContent).toMatch(/not an Ethiopia OLS/)
    expect(screen.getByText(/Leftover US placement SHAP/)).toBeInTheDocument()
  })
})

import { getPathwayEstimate } from '../api/student'

describe('S1 student identity card', () => {
  it('shows name, student ID, contact details and expected graduation', async () => {
    getStudentProfile.mockResolvedValue({
      program: 'BSc Civil Engineering',
      department: 'Civil Engineering',
      department_source: 'programme name',
      institution: 'Addis Ababa University',
      enrollment_year: 2023,
      eligibility: { label: 'Eligibility', pct: 62, note: 'Pass-rate proxy.' },
      identity: {
        full_name: 'Hanna Tesfaye Bekele', username: 'student', student_id: 'AAU/0123/14',
        email: 'hanna.tesfaye@example.et', phone: '+251 91 234 5678', gender: 'female',
        date_of_birth: '2004-03-14', home_region: 'Oromia', institution: 'Addis Ababa University',
        program: 'BSc Civil Engineering', department: 'Civil Engineering', field: 'Engineering & Technology',
        enrollment_year: 2023, programme_length_years: 5, expected_graduation_year: 2028,
        editable: ['display_name', 'email', 'phone', 'home_region'], note: 'Registrar record.',
      },
    })
    render(<ProfilePage />)
    await waitFor(() => expect(screen.getByTestId('identity-card')).toBeInTheDocument())
    const card = screen.getByTestId('identity-card').textContent
    expect(card).toMatch(/Hanna Tesfaye Bekele/)
    expect(card).toMatch(/AAU\/0123\/14/)
    expect(card).toMatch(/hanna\.tesfaye@example\.et/)
    expect(card).toMatch(/2028/)
    expect(screen.getByText('Edit contact details')).toBeInTheDocument()
    expect(screen.getByText('From the programme name')).toBeInTheDocument()
  })
})

describe('S6 pathway estimate form', () => {
  it('pre-fills the programme from a clicked node and renders the estimate sentence', async () => {
    getPathways.mockResolvedValue({
      note: 'Simulated join backbone.',
      programs: [
        { program: 'BSc Civil Engineering', field: 'Engineering & Technology' },
        { program: 'BSc Mechanical Engineering', field: 'Engineering & Technology' },
      ],
      occupations: [{ occupation: 'Civil Engineer', field: 'Engineering & Technology' }],
      edges: [
        { source: 'BSc Civil Engineering', target: 'Civil Engineer', sector: 'Construction' },
        { source: 'BSc Mechanical Engineering', target: 'Civil Engineer', sector: 'Construction' },
      ],
    })
    getPathwayEstimate.mockResolvedValue({
      program: 'BSc Civil Engineering', field: 'Engineering & Technology',
      occupations: [{ occupation: 'Civil Engineer', sector: 'Construction' }],
      employment_6mo_pct: 62.1, employment_12mo_pct: 62.1, months_to_first_job: 5.5,
      starting_pay_etb_month: 16000, institutions: 30, year: 2026,
      unadjusted: { employment_6mo_pct: 57.1, employment_12mo_pct: 57.1, months_to_first_job: 6.9 },
      grade: {
        input: 'exam', exam_score: 70, quartile: 'top', text: 'top quartile text',
        distribution: { year: 2026, band: 'Natural science', p25: 42, p50: 50, p75: 58, cutoff: 55 },
      },
      same_rate_note: 'The six-month and one-year rates are the same figure in the simulated tables.',
      basis: 'simulated estimate', method: 'Programme averages; simulated estimate.',
    })
    render(<PathwayMapPage />)
    await waitFor(() => expect(screen.getByTestId('pathway-form')).toBeInTheDocument())
    expect(screen.getAllByTestId('program-node')).toHaveLength(2)

    fireEvent.click(screen.getAllByTestId('program-node')[1])
    expect(screen.getByRole('combobox', { name: 'Programme' }).value).toBe('BSc Mechanical Engineering')
    fireEvent.click(screen.getAllByTestId('program-node')[0])
    expect(screen.getByRole('combobox', { name: 'Programme' }).value).toBe('BSc Civil Engineering')

    fireEvent.change(screen.getByLabelText('Grade'), { target: { value: '70' } })
    fireEvent.submit(screen.getByTestId('pathway-form'))
    await waitFor(() => expect(screen.getByTestId('pathway-estimate')).toBeInTheDocument())
    expect(getPathwayEstimate).toHaveBeenCalledWith({ program: 'BSc Civil Engineering', stream: 'natural', exam_score: 70 })
    const text = screen.getByTestId('pathway-estimate').textContent
    expect(text).toMatch(/Likely occupation: Civil Engineer \(Construction\)/)
    expect(text).toMatch(/62\.1%.*within 6 months/)
    expect(text).toMatch(/5\.5 months/)
    expect(text).toMatch(/ETB 16,000 a month/)
    expect(text).toMatch(/top quartile text/)
    expect(text).toMatch(/simulated estimate/i)
  })
})
