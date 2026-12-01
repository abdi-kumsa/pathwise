import client from './client'

export const getStudentProfile = async () => {
  const { data } = await client.get('/api/student/profile')
  return data
}

export const getLabourOutlook = async (field) => {
  const { data } = await client.get('/api/student/labour-outlook', { params: field ? { field } : {} })
  return data
}

export const getDemandComparison = async () => {
  const { data } = await client.get('/api/student/demand-comparison')
  return data
}

export const getFieldAlignment = async () => {
  const { data } = await client.get('/api/student/field-alignment')
  return data
}

export const getSupplyDemandGap = async () => {
  const { data } = await client.get('/api/student/supply-demand-gap')
  return data
}

export const getAlternatives = async (currentField) => {
  const { data } = await client.get('/api/student/alternatives', {
    params: currentField ? { current_field: currentField } : {},
  })
  return data
}

export const getSkillGaps = async () => {
  const { data } = await client.get('/api/student/skill-gaps')
  return data
}

export const getPathways = async () => {
  const { data } = await client.get('/api/student/pathways')
  return data
}

export const getOpportunities = async () => {
  const { data } = await client.get('/api/student/opportunities')
  return data
}

/** What should I study? Departments open to an exam score and stream, ranked. */
export const getStudyOptions = async (params) => {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null))
  const { data } = await client.get('/api/student/study-options', { params: clean })
  return data
}

/** A student edits their own name, e-mail, phone or home region (STUDENT only). */
export const updateStudentProfile = async (changes) => {
  const { data } = await client.patch('/api/student/profile', changes)
  return data
}

/** Which job a programme leads to, how likely and how soon, for an exam score or GPA. */
export const getPathwayEstimate = async (params) => {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null))
  const { data } = await client.get('/api/student/pathway-estimate', { params: clean })
  return data
}
