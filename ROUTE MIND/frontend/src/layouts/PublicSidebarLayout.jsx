import React, { useState, useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Menu, X, Sun, Moon } from 'lucide-react'
import { RouteMindLogo } from '../components/RouteMindLogo'
import { useTheme } from '../context/ThemeContext'

/**
 * Shared left-side navigation shell for public pages (Landing, Sign In, Register,
 * Application Status, Register Company, Driver Activation).
 * Desktop (lg+): sticky left rail. Mobile/tablet (<lg): slim top bar + slide-over left drawer.
 */
export function PublicSidebarLayout({
  children,
  homeHref = '/',
  isAnchorHome = false,
  navItems = [],
  actions = [],
  note = null,
}) {
  const { dark, toggleTheme } = useTheme()
  const location = useLocation()
  const [drawerOpen, setDrawerOpen] = useState(false)

  useEffect(() => {
    setDrawerOpen(false)
  }, [location.pathname, location.hash])

  useEffect(() => {
    if (!drawerOpen) return
    const onKey = (e) => {
      if (e.key === 'Escape') setDrawerOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawerOpen])

  const renderLink = (item, onAfterClick) => {
    const Icon = item.icon
    const cls = (active) =>
      `w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-semibold min-w-0 transition ${
        active
          ? 'bg-[var(--rm-surface-alt)] text-[var(--rm-primary)]'
          : 'text-[var(--rm-text-muted)] hover:text-[var(--rm-text)] hover:bg-[var(--rm-surface-alt)]/70'
      }`

    if (item.href) {
      const isHashActive = location.hash === item.href || (!location.hash && item.href === '#home')
      return (
        <a
          key={item.href}
          href={item.href}
          onClick={onAfterClick}
          className={cls(isHashActive)}
        >
          {Icon && <Icon className="w-4 h-4 shrink-0" />}
          <span className="truncate">{item.label}</span>
        </a>
      )
    }

    const active = location.pathname === item.to
    return (
      <Link
        key={item.to}
        to={item.to}
        onClick={onAfterClick}
        aria-current={active ? 'page' : undefined}
        className={cls(active)}
      >
        {Icon && <Icon className="w-4 h-4 shrink-0" />}
        <span className="truncate">{item.label}</span>
      </Link>
    )
  }

  const renderAction = (action, onAfterClick) => {
    const variantCls = action.variant === 'primary' ? 'rm-btn-primary' : 'rm-btn-secondary'
    return (
      <Link
        key={action.to + action.label}
        to={action.to}
        onClick={onAfterClick}
        className={`${variantCls} w-full py-2.5 px-3 text-sm justify-center whitespace-nowrap`}
      >
        {action.label}
      </Link>
    )
  }

  const sidebarBody = (onAfterClick, showClose = false) => (
    <>
      <div className="shrink-0 h-16 px-4 border-b border-[var(--rm-border)] flex items-center justify-between gap-2">
        {isAnchorHome ? (
          <a href={homeHref} aria-label="RouteMind home" onClick={onAfterClick} className="min-w-0">
            <RouteMindLogo size={28} />
          </a>
        ) : (
          <Link to={homeHref} aria-label="RouteMind home" onClick={onAfterClick} className="min-w-0">
            <RouteMindLogo size={28} />
          </Link>
        )}
        {showClose && (
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close navigation menu"
            className="p-2 rounded-lg text-[var(--rm-text-muted)] hover:text-[var(--rm-text)] hover:bg-[var(--rm-surface-alt)] shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      <nav
        aria-label="Main navigation"
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-4 flex flex-col gap-1"
      >
        {navItems.map((item) => renderLink(item, onAfterClick))}
      </nav>

      <div className="shrink-0 border-t border-[var(--rm-border)] p-3 flex flex-col gap-2">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm font-semibold text-[var(--rm-text-muted)] hover:text-[var(--rm-text)] hover:bg-[var(--rm-surface-alt)] transition"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            {dark ? <Sun className="w-4 h-4 shrink-0" /> : <Moon className="w-4 h-4 shrink-0" />}
            <span className="truncate">{dark ? 'Light Theme' : 'Dark Theme'}</span>
          </span>
        </button>

        {actions.map((action) => renderAction(action, onAfterClick))}

        {note && (
          <p className="pt-1 px-1 text-[11px] text-[var(--rm-text-muted)] leading-snug">
            {note}
          </p>
        )}
      </div>
    </>
  )

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[var(--rm-bg)] text-[var(--rm-text)]">
      {/* Desktop persistent left sidebar */}
      <aside
        aria-label="Site navigation"
        className="hidden lg:flex lg:flex-col lg:w-60 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen z-30 bg-[var(--rm-surface)] border-r border-[var(--rm-border)] no-print"
      >
        {sidebarBody(undefined, false)}
      </aside>

      {/* Mobile/tablet compact top header with drawer trigger */}
      <header className="lg:hidden sticky top-0 z-[550] h-14 px-3 bg-[var(--rm-surface)] border-b border-[var(--rm-border)] flex items-center justify-between gap-2 no-print">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={drawerOpen}
            className="p-2 rounded-lg text-[var(--rm-text)] hover:bg-[var(--rm-surface-alt)] shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>
          {isAnchorHome ? (
            <a href={homeHref} aria-label="RouteMind home" className="min-w-0 shrink-0">
              <RouteMindLogo size={26} />
            </a>
          ) : (
            <Link to={homeHref} aria-label="RouteMind home" className="min-w-0 shrink-0">
              <RouteMindLogo size={26} />
            </Link>
          )}
        </div>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
          className="p-2 rounded-lg text-[var(--rm-text-muted)] hover:text-[var(--rm-text)] hover:bg-[var(--rm-surface-alt)] shrink-0"
        >
          {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </header>

      {/* Mobile/tablet left slide-over drawer */}
      {drawerOpen && (
        <div className="lg:hidden fixed inset-0 z-[600] flex no-print" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div
            className="fixed inset-0 bg-black/45"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-[610] w-64 max-w-[85vw] h-full flex flex-col bg-[var(--rm-surface)] border-r border-[var(--rm-border)] shadow-2xl">
            {sidebarBody(() => setDrawerOpen(false), true)}
          </aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        {children}
      </div>
    </div>
  )
}
