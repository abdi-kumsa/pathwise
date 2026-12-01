import axios from 'axios'

const TOKEN_KEY = 'pathwise.token'

// Which university an administrator is looking at on the university pages.
// Per tab (sessionStorage) and cleared on every sign-in and sign-out, so it can
// never follow a different account. The API checks the grant itself: for any
// role but ADMIN a different ?institution= is refused, not narrowed.
const VIEW_KEY = 'pathwise.viewInstitution'
export const VIEW_EVENT = 'pathwise:view-institution'
export const getViewInstitution = () => sessionStorage.getItem(VIEW_KEY) || ''
export const setViewInstitution = (name) => {
  if (name) sessionStorage.setItem(VIEW_KEY, name)
  else sessionStorage.removeItem(VIEW_KEY)
  window.dispatchEvent(new Event(VIEW_EVENT))
}

export const getToken = () => localStorage.getItem(TOKEN_KEY)
export const setToken = (t) => { sessionStorage.removeItem(VIEW_KEY); localStorage.setItem(TOKEN_KEY, t) }
export const clearToken = () => { sessionStorage.removeItem(VIEW_KEY); localStorage.removeItem(TOKEN_KEY) }

const client = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:8000',
  headers: {
    'Content-Type': 'application/json',
  },
  // A cold forecast on a small plan can take a minute; the API keeps the
  // memo warm, but leave room for the rare recompute.
  timeout: 120000,
})

// Attach the bearer token to every outgoing request. Reading from localStorage
// per request rather than capturing it once means a fresh login takes effect
// immediately, with no need to rebuild the client.
client.interceptors.request.use((config) => {
  const token = getToken()
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  const view = getViewInstitution()
  if (view && config.url?.startsWith('/api/institution/') && !(config.params && 'institution' in config.params)) {
    config.params = { ...(config.params || {}), institution: view }
  }
  return config
})

client.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status

    // 401 means the token is missing, expired, or invalid — drop it and send
    // the user back to login. Skipped for the login call itself, where a 401 is
    // simply wrong credentials and must surface as an inline form error.
    const isLoginCall = error.config?.url?.includes('/api/auth/login')
    const isPageView = error.config?.url?.includes('/api/auth/page-view')
    if (status === 401 && !isLoginCall && !isPageView) {
      clearToken()
      if (window.location.pathname !== '/login') {
        window.location.replace('/login?expired=1')
      }
    }

    // 403 is a role problem, not a session problem. Keep the session and let
    // the page render the message — logging out here would be baffling.
    let message =
      error.response?.data?.detail ||
      error.response?.data?.message ||
      error.message ||
      'An unexpected error occurred'

    if (error.code === 'ECONNABORTED' || (typeof message === 'string' && message.includes('timeout'))) {
      message = 'The server took too long to respond. It may be refreshing its forecasts; please try again in a moment.'
    } else if (message === 'Network Error') {
      message = 'Could not connect to backend server. It may still be starting up.'
    } else if (Array.isArray(message)) {
      message = message.map((m) => (typeof m === 'object' && m?.msg ? m.msg : String(m))).join(', ')
    } else if (typeof message === 'object' && message !== null) {
      message = message.msg || message.message || JSON.stringify(message)
    }

    const wrapped = new Error(String(message))
    wrapped.status = status
    return Promise.reject(wrapped)
  }
)

export default client
