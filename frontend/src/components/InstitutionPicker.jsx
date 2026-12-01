import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'

import { useAuth } from '../context/AuthContext'
import { getInstitutionOptions } from '../api/users'
import { getViewInstitution, setViewInstitution } from '../api/client'

/**
 * "Viewing: <university>" — lets an administrator open the university pages
 * for any institution, not only the first one. Shown on /university/* for
 * ADMIN only; a university account always sees its own institution, and the
 * API refuses any other for it. Each switch is written to the audit log by
 * the API (cross_institution_read).
 */
export default function InstitutionPicker() {
  const { user } = useAuth()
  const { pathname } = useLocation()
  const [options, setOptions] = useState([])
  const show = user?.role === 'ADMIN' && pathname.startsWith('/university')

  useEffect(() => {
    if (!show || options.length) return
    getInstitutionOptions().then(setOptions).catch(() => setOptions([]))
  }, [show, options.length])

  if (user?.role === 'ADMIN' && pathname.startsWith('/student')) {
    return (
      <span className="inst-picker" title="The student pages use the demo student's record when an administrator opens them">
        Viewing as the demo student
      </span>
    )
  }
  if (!show || !options.length) return null
  const value = getViewInstitution() || options[0].name

  return (
    <label className="inst-picker">
      <span>Viewing</span>
      <select value={value} onChange={e => setViewInstitution(e.target.value === options[0].name ? '' : e.target.value)}
              aria-label="University to view">
        {options.map(o => (
          <option key={o.name} value={o.name}>
            {o.name}{o.type === 'private' ? ' (private)' : ''}
          </option>
        ))}
      </select>
      <style>{`
        .inst-picker { display: flex; align-items: center; gap: 8px; margin-left: auto; font-size: 12.5px; color: var(--text-secondary); }
        .inst-picker select {
          border: 1px solid var(--border); border-radius: 8px; padding: 6px 10px; background: #fff;
          font-size: 13px; color: var(--navy); font-weight: 500; max-width: 340px;
        }
      `}</style>
    </label>
  )
}
