import { useEffect, useState } from 'react'
import { useAppSelector } from './store'
import Dashboard from './pages/Dashboard'
import Login from './pages/Login'
import Register from './pages/Register'

// Redux controla el acceso; las rutas solo deciden qué sección se muestra.
const currentPath = () => {
  let pathname = window.location.pathname
  while (pathname.length > 1 && pathname.endsWith('/')) {
    pathname = pathname.slice(0, -1)
  }
  return pathname || '/'
}
const privatePaths = ['/dashboard', '/grupos', '/gastos']

type PrivatePath = '/dashboard' | '/grupos' | '/gastos'

const groupPathPattern = /^\/grupos\/([^/]+)$/
const groupIdFromPath = (path: string) => groupPathPattern.exec(path)?.[1]
const isPrivatePath = (path: string) => privatePaths.includes(path) || groupIdFromPath(path) !== undefined

const sectionByPath = {
  '/dashboard': 'home',
  '/grupos': 'groups',
  '/gastos': 'expenses',
} as const
const pathBySection = {
  home: '/dashboard',
  groups: '/grupos',
  expenses: '/gastos',
} as const

function App() {
  const [path, setPath] = useState(currentPath)
  const isAuthenticated = useAppSelector((state) => state.auth.isAuthenticated)

  useEffect(() => {
    const onNavigation = () => setPath(currentPath())
    window.addEventListener('popstate', onNavigation)
    return () => window.removeEventListener('popstate', onNavigation)
  }, [])

  const effectivePath =
    isAuthenticated && !isPrivatePath(path)
      ? '/dashboard'
      : !isAuthenticated && isPrivatePath(path)
        ? '/login'
        : path

  // redirige al inicio tras autenticarse y al login al cerrar sesión.
  useEffect(() => {
    if (window.location.pathname !== effectivePath) {
      window.history.replaceState(null, '', effectivePath)
    }
  }, [effectivePath])

  const navigatePrivate = (destination: string) => {
    if (destination === effectivePath) return
    window.history.pushState(null, '', destination)
    setPath(destination)
  }

  useEffect(() => {
    const pageTitle = isAuthenticated
      ? effectivePath === '/grupos'
        ? 'Mis grupos'
        : groupIdFromPath(effectivePath)
          ? 'Grupo'
          : effectivePath === '/gastos'
            ? 'Gastos'
            : 'Inicio'
      : effectivePath === '/register' ? 'Crear cuenta' : 'Iniciar sesión'

    document.title = `${pageTitle} | Cuentas Claras`
  }, [isAuthenticated, effectivePath])

  if (isAuthenticated) {
    const groupId = groupIdFromPath(effectivePath)
    return (
      <Dashboard
        section={groupId ? 'groups' : sectionByPath[effectivePath as PrivatePath] ?? 'home'}
        groupId={groupId}
        onNavigate={(section) => navigatePrivate(pathBySection[section])}
        onOpenGroup={(id) => navigatePrivate(`/grupos/${encodeURIComponent(id)}`)}
      />
    )
  }

  if (effectivePath === '/register') return <Register />
  return <Login />
}

export default App
