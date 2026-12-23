import React, { useState, useEffect, useCallback, useRef } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Home, Package, Truck, Route as RouteIcon, BarChart3, Building2, Users,
  AlertTriangle, PlayCircle, ClipboardCheck, LogOut, Bell,
  Sun, Moon, Scale, Menu, X, Shield, FileText, Radio, UserCircle,
  UserCheck, Navigation, Coffee, History, Eye,
} from 'lucide-react'
import { RouteMindLogo } from '../components/RouteMindLogo'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { useTheme } from '../context/ThemeContext'
import api from '../services/api'

function isNavItemActive(to, location) {
  const [targetPath, targetSearch = ''] = to.split('?')
  const currentParams = new URLSearchParams(location.search)
  const currentTab = currentParams.get('tab')

  if (targetSearch) {
    const targetParams = new URLSearchParams(targetSearch)
    if (location.pathname !== targetPath) return false
    for (const [key, val] of targetParams.entries()) {
      if (currentParams.get(key) !== val) return false
    }
    return true
  }

  if (targetPath === '/driver') {
    return location.pathname === '/driver' && (!currentTab || currentTab === 'dashboard')
  }
  if (targetPath === '/invoices') {
    return location.pathname === '/invoices' && currentTab !== 'statements'
  }
  if (targetPath === '/orders') {
    return location.pathname === '/orders'
  }
  return location.pathname === targetPath || location.pathname.startsWith(`${targetPath}/`)
}

export function AppLayout() {
  const { user, company, companies, companyContextVersion, switchCompany, loadCompaniesForAdmin, logout } = useAuth()
  const { addToast } = useToast()
  const { dark, toggleTheme } = useTheme()
  const navigate = useNavigate()
  const location = useLocation()
  const [notifOpen, setNotifOpen] = useState(false)
  const [notifications, setNotifications] = useState([])
  const [unread, setUnread] = useState(0)
  const [mobileMenu, setMobileMenu] = useState(false)
  const notifContainerRef = useRef(null)
  const mobileNotifRef = useRef(null)

  const role = user?.role || 'driver'

  const loadNotifications = useCallback(async () => {
    try {
      const { data } = await api.get('/notifications')
      setNotifications(data.notifications || [])
      setUnread(data.unread_count || 0)
    } catch {
      // ignore
    }
  }, [])

  // Controlled polling keeps Admin, Warehouse Manager & Driver synchronized without logout
  useEffect(() => {
    loadNotifications()
    const timer = setInterval(loadNotifications, 20000)
    return () => clearInterval(timer)
  }, [companyContextVersion, loadNotifications])

  // Close mobile drawer on route/tab navigation
  useEffect(() => {
    setMobileMenu(false)
  }, [location.pathname, location.search])

  // Close notifications popover on outside click & Escape key
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setNotifOpen(false)
        setMobileMenu(false)
      }
    }
    const onClickOutside = (e) => {
      const inDesktop = notifContainerRef.current?.contains(e.target)
      const inMobile = mobileNotifRef.current?.contains(e.target)
      if (!inDesktop && !inMobile) setNotifOpen(false)
    }
    window.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onClickOutside)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onClickOutside)
    }
  }, [])

  const handleMarkAllRead = async () => {
    try {
      await api.patch('/notifications/mark-read', {})
      setUnread(0)
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })))
    } catch {
      // ignore
    }
  }

  const handleLogout = async () => {
    await logout()
    navigate('/')
  }

  const handleCompanySelect = (cid) => {
    if (!cid) {
      switchCompany(null)
      navigate('/admin')
      return
    }
    const found = companies.find((c) => c.id === cid)
    if (found) {
      switchCompany(found)
      if (['/admin', '/registrations'].includes(window.location.pathname)) {
        navigate('/dashboard')
      }
      addToast(`Switched workspace to ${found.name}.`, 'info')
    }
  }

  const initials = (user?.name || 'RM')
    .split(' ')
    .map((s) => s[0])
    .join('')
    .toUpperCase()
    .slice(0, 2)

  const roleLabel =
    role === 'admin' ? 'Central Admin' : role === 'warehouse_manager' ? 'Warehouse Manager' : 'Driver'

  const homeRoute = role === 'driver' ? '/driver' : role === 'admin' && !company ? '/admin' : '/dashboard'

  // Role-specific navigation (Maintenance, Expenses, Risk Zones & What-If Lab REMOVED)
  const primaryNav =
    role === 'driver'
      ? [
          { to: '/driver', label: 'Dashboard', icon: Home },
          { to: '/driver?tab=deliveries', label: 'My Deliveries', icon: Package },
          { to: '/driver?tab=trips', label: 'My Trips', icon: RouteIcon },
          { to: '/driver?tab=navigation', label: 'Navigation', icon: Navigation },
          { to: '/inspections', label: 'Inspections', icon: ClipboardCheck },
        ]
      : role === 'admin' && !company
      ? [
          { to: '/admin', label: 'Platform', icon: Shield },
          { to: '/registrations', label: 'Registrations', icon: UserCheck },
        ]
      : [
          ...(role === 'admin' ? [{ to: '/admin', label: 'Platform', icon: Shield }] : []),
          { to: '/dashboard', label: 'Dashboard', icon: Home },
          { to: '/overview', label: 'Overview', icon: Eye },
          { to: '/orders', label: 'Orders', icon: Package },
          { to: '/fleet', label: 'Fleet', icon: Truck },
          { to: '/routes', label: 'Routes', icon: RouteIcon },
          { to: '/reports', label: 'Reports', icon: BarChart3 },
        ]

  const subNav =
    role === 'driver'
      ? [
          { to: '/driver?tab=vehicle', label: 'My Vehicle', icon: Truck },
          { to: '/driver?tab=breakdown', label: 'Breakdown', icon: AlertTriangle },
          { to: '/driver?tab=rest', label: 'Rest Requests', icon: Coffee },
          { to: '/driver?tab=history', label: 'Delivery History', icon: History },
          { to: '/profile', label: 'Profile', icon: UserCircle },
        ]
      : role === 'admin' && !company
      ? []
      : role === 'admin'
      ? [
          { to: '/registrations', label: 'Registrations', icon: UserCheck },
          { to: '/warehouses', label: 'Warehouses', icon: Building2 },
          { to: '/drivers', label: 'Drivers', icon: Users },
          { to: '/users', label: 'Team & Logins', icon: Shield },
          { to: '/dispatch', label: 'Dispatch', icon: Truck },
          { to: '/operations', label: 'Tracking & Rest', icon: Radio },
          { to: '/breakdown', label: 'Breakdowns', icon: AlertTriangle },
          { to: '/inspections', label: 'Inspections', icon: ClipboardCheck },
          { to: '/simulation', label: 'Simulation', icon: PlayCircle },
          { to: '/comparison', label: 'Provider Comparison', icon: Scale },
        ]
      : [
          { to: '/warehouses', label: 'My Warehouse', icon: Building2 },
          { to: '/drivers', label: 'Drivers', icon: Users },
          { to: '/users', label: 'Team & Logins', icon: Shield },
          { to: '/orders/import', label: 'CSV Import', icon: Package },
          { to: '/dispatch', label: 'Dispatch', icon: Truck },
          { to: '/operations', label: 'Tracking & Rest', icon: Radio },
          { to: '/breakdown', label: 'Breakdowns', icon: AlertTriangle },
          { to: '/inspections', label: 'Inspections', icon: ClipboardCheck },
          { to: '/invoices', label: 'Invoices', icon: FileText },
          { to: '/simulation', label: 'Simulation', icon: PlayCircle },
          { to: '/comparison', label: 'Provider Comparison', icon: Scale },
          { to: '/profile', label: 'Profile', icon: UserCircle },
        ]

  const renderNotifDropdown = (positionClass) => (
    <div className={`${positionClass} w-80 max-w-[calc(100vw-1.5rem)] rm-card shadow-xl z-[700] overflow-hidden`}>
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--rm-border)]">
        <span className="text-xs font-bold text-[var(--rm-text)]">Notifications ({unread})</span>
        {unread > 0 && (
          <button
            type="button"
            onClick={handleMarkAllRead}
            className="text-xs text-[var(--rm-primary)] font-semibold hover:underline"
          >
            Mark all read
          </button>
        )}
      </div>
      <div className="max-h-72 overflow-y-auto divide-y divide-[var(--rm-border)]">
        {notifications.length === 0 ? (
          <div className="p-4 text-xs text-[var(--rm-text-muted)] text-center">No notifications yet.</div>
        ) : (
          notifications.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => {
                setNotifOpen(false)
                if (n.link_path) navigate(n.link_path)
              }}
              className={`w-full text-left p-3 text-xs hover:bg-[var(--rm-surface-alt)] transition ${!n.is_read ? 'bg-[var(--rm-info-bg)]/60' : ''}`}
            >
              <div className="font-bold text-[var(--rm-text)]">{n.title}</div>
              <div className="text-[var(--rm-text-muted)] mt-0.5">{n.message}</div>
            </button>
          ))
        )}
      </div>
    </div>
  )

  const renderNavLink = (item, onAfterClick) => {
    const active = isNavItemActive(item.to, location)
    return (
      <Link
        key={item.to}
        to={item.to}
        onClick={onAfterClick}
        title={item.label}
        aria-current={active ? 'page' : undefined}
        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13.5px] font-semibold leading-tight min-w-0 transition ${
          active
            ? 'bg-[var(--rm-surface-alt)] text-[var(--rm-primary)] ring-1 ring-inset ring-[var(--rm-border)]'
            : 'text-[var(--rm-text-muted)] hover:text-[var(--rm-text)] hover:bg-[var(--rm-surface-alt)]/65'
        }`}
      >
        <item.icon className="w-4 h-4 shrink-0" />
        <span className="truncate">{item.label}</span>
      </Link>
    )
  }

  const renderSidebarContent = ({ isMobile = false } = {}) => {
    const closeDrawer = isMobile ? () => setMobileMenu(false) : undefined
    return (
      <>
        {/* Brand + Workspace Context (non-scrolling) */}
        <div className="shrink-0 border-b border-[var(--rm-border)]">
          <div className="h-16 px-4 flex items-center justify-between gap-2">
            <Link to={homeRoute} onClick={closeDrawer} className="min-w-0">
              <RouteMindLogo size={28} />
            </Link>
            {isMobile && (
              <button
                type="button"
                onClick={() => setMobileMenu(false)}
                aria-label="Close menu"
                className="p-2 rounded-lg text-[var(--rm-text-muted)] hover:text-[var(--rm-text)] hover:bg-[var(--rm-surface-alt)] shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>

          {role === 'admin' && (
            <div className="px-3 pb-3">
              <label htmlFor={isMobile ? 'rm-company-select-mobile' : 'rm-company-select'} className="block text-[10px] font-bold uppercase tracking-wider text-[var(--rm-text-muted)] px-1 mb-1">
                Workspace
              </label>
              <select
                id={isMobile ? 'rm-company-select-mobile' : 'rm-company-select'}
                aria-label="Select company workspace"
                value={company?.id || ''}
                onFocus={() => loadCompaniesForAdmin()}
                onChange={(e) => {
                  handleCompanySelect(e.target.value)
                  if (isMobile) setMobileMenu(false)
                }}
                className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-alt)] text-[var(--rm-text)] text-xs font-semibold px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--rm-accent)]"
              >
                <option value="">All Companies (Platform)</option>
                {companies.filter((c) => c.status === 'approved').map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          )}

          {role === 'warehouse_manager' && company && (
            <div className="px-3 pb-3">
              <div className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[var(--rm-surface-alt)] text-[var(--rm-accent)] border border-[var(--rm-border)] truncate" title={company.name}>
                {company.name}
              </div>
            </div>
          )}
        </div>

        {/* Scrollable Vertical Navigation Links (zero overlap guaranteed) */}
        <nav
          aria-label="Primary navigation"
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-3 flex flex-col gap-5"
        >
          <div className="flex flex-col gap-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--rm-text-muted)] px-3 pb-1">
              Main
            </div>
            {primaryNav.map((item) => renderNavLink(item, closeDrawer))}
          </div>

          {subNav.length > 0 && (
            <div className="flex flex-col gap-1 pt-2 border-t border-[var(--rm-border)]">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--rm-text-muted)] px-3 pb-1">
                {role === 'driver' ? 'Vehicle & Account' : 'Operations'}
              </div>
              {subNav.map((item) => renderNavLink(item, closeDrawer))}
            </div>
          )}
        </nav>

        {/* Bottom Utility & Account Footer (non-scrolling) */}
        <div className="shrink-0 border-t border-[var(--rm-border)] p-3 flex flex-col gap-2">
          {!isMobile && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleTheme}
                title={dark ? 'Switch to light theme' : 'Switch to dark theme'}
                aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
                className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-[var(--rm-text-muted)] hover:text-[var(--rm-text)] hover:bg-[var(--rm-surface-alt)] border border-[var(--rm-border)] transition"
              >
                {dark ? <Sun className="w-3.5 h-3.5 shrink-0" /> : <Moon className="w-3.5 h-3.5 shrink-0" />}
                <span>{dark ? 'Light' : 'Dark'}</span>
              </button>

              <div className="relative flex-1" ref={notifContainerRef}>
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen((o) => !o)
                    if (!notifOpen) loadNotifications()
                  }}
                  aria-label="Notifications"
                  className="w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-[var(--rm-text-muted)] hover:text-[var(--rm-text)] hover:bg-[var(--rm-surface-alt)] border border-[var(--rm-border)] transition relative"
                >
                  <Bell className="w-3.5 h-3.5 shrink-0" />
                  <span>Alerts</span>
                  {unread > 0 && (
                    <span className="absolute top-1 right-1.5 w-2 h-2 rounded-full bg-red-600 ring-2 ring-[var(--rm-surface)]" />
                  )}
                </button>
                {notifOpen && renderNotifDropdown('absolute left-full bottom-0 ml-2')}
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 pt-0.5">
            {role === 'admin' ? (
              <div
                title={user?.name}
                className="flex-1 min-w-0 flex items-center gap-2.5 p-1.5 rounded-lg text-left"
              >
                <span className="w-8 h-8 rounded-full bg-[var(--rm-primary)] text-[var(--rm-primary-contrast)] text-xs font-extrabold flex items-center justify-center shrink-0">
                  {initials}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-bold text-[var(--rm-text)] truncate">{user?.name || 'User'}</span>
                  <span className="block text-[11px] text-[var(--rm-text-muted)] truncate">{roleLabel}</span>
                </span>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (closeDrawer) closeDrawer()
                  navigate('/profile')
                }}
                title={user?.name}
                aria-label="Open profile"
                className="flex-1 min-w-0 flex items-center gap-2.5 p-1.5 rounded-lg hover:bg-[var(--rm-surface-alt)] transition text-left"
              >
                <span className="w-8 h-8 rounded-full bg-[var(--rm-primary)] text-[var(--rm-primary-contrast)] text-xs font-extrabold flex items-center justify-center shrink-0">
                  {initials}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-bold text-[var(--rm-text)] truncate">{user?.name || 'User'}</span>
                  <span className="block text-[11px] text-[var(--rm-text-muted)] truncate">{roleLabel}</span>
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={handleLogout}
              title="Sign out"
              aria-label="Sign out"
              className="p-2 rounded-lg text-[var(--rm-text-muted)] hover:text-[var(--rm-danger-text)] hover:bg-[var(--rm-danger-bg)] transition shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </>
    )
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[var(--rm-bg)] text-[var(--rm-text)]">
      {/* Desktop Persistent Left Sidebar */}
      <aside
        aria-label="Sidebar navigation"
        className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen z-30 bg-[var(--rm-surface)] border-r border-[var(--rm-border)] no-print"
      >
        {renderSidebarContent({ isMobile: false })}
      </aside>

      {/* Mobile/Tablet Slim Header */}
      <header className="lg:hidden sticky top-0 z-[550] h-14 px-3 bg-[var(--rm-surface)] border-b border-[var(--rm-border)] flex items-center justify-between gap-2 no-print">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenu((m) => !m)}
            aria-label="Toggle menu"
            aria-expanded={mobileMenu}
            className="p-2 rounded-lg text-[var(--rm-text)] hover:bg-[var(--rm-surface-alt)] shrink-0"
          >
            {mobileMenu ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <Link to={homeRoute} className="shrink-0 min-w-0">
            <RouteMindLogo size={26} />
          </Link>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={toggleTheme}
            title={dark ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
            className="p-2 rounded-lg text-[var(--rm-text-muted)] hover:text-[var(--rm-text)] hover:bg-[var(--rm-surface-alt)] transition"
          >
            {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <div className="relative" ref={mobileNotifRef}>
            <button
              type="button"
              onClick={() => {
                setNotifOpen((o) => !o)
                if (!notifOpen) loadNotifications()
              }}
              aria-label="Notifications"
              className="p-2 rounded-lg text-[var(--rm-text-muted)] hover:text-[var(--rm-text)] hover:bg-[var(--rm-surface-alt)] transition relative"
            >
              <Bell className="w-4 h-4" />
              {unread > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-red-600 ring-2 ring-[var(--rm-surface)]" />
              )}
            </button>
            {notifOpen && renderNotifDropdown('fixed right-3 top-16')}
          </div>

          {role === 'admin' ? (
            <div
              title={user?.name}
              className="w-8 h-8 rounded-full bg-[var(--rm-primary)] text-[var(--rm-primary-contrast)] text-xs font-extrabold flex items-center justify-center shrink-0"
            >
              {initials}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => navigate('/profile')}
              title={user?.name}
              aria-label="Open profile"
              className="w-8 h-8 rounded-full bg-[var(--rm-primary)] text-[var(--rm-primary-contrast)] text-xs font-extrabold flex items-center justify-center shrink-0"
            >
              {initials}
            </button>
          )}
        </div>
      </header>

      {/* Mobile/Tablet Left Slide-Over Drawer */}
      {mobileMenu && (
        <div className="lg:hidden fixed inset-0 z-[600] flex no-print" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div
            className="fixed inset-0 bg-black/45"
            onClick={() => setMobileMenu(false)}
            aria-hidden="true"
          />
          <aside className="relative z-[610] w-72 max-w-[85vw] h-full flex flex-col bg-[var(--rm-surface)] border-r border-[var(--rm-border)] shadow-2xl">
            {renderSidebarContent({ isMobile: true })}
          </aside>
        </div>
      )}

      {/* Main Page Workspace */}
      <main className="flex-1 min-w-0 w-full max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <Outlet key={`${role}-${company?.id || 'global'}-${companyContextVersion}`} />
      </main>
    </div>
  )
}
