import React, { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Mail, Lock, ShieldCheck, KeyRound, AlertTriangle, ClipboardList, Home, LogIn, Copy, Check } from 'lucide-react'
import { RouteMindLogo } from '../components/RouteMindLogo'
import { PasswordInput } from '../components/PasswordInput'
import { PublicSidebarLayout } from '../layouts/PublicSidebarLayout'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import api from '../services/api'

export default function LoginPage() {
  const { login, sessionExpired } = useAuth()
  const { addToast } = useToast()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [pendingInfo, setPendingInfo] = useState(null)

  const [resetStep, setResetStep] = useState(0)
  const [resetInfo, setResetInfo] = useState(null)
  const [resetError, setResetError] = useState('')
  const [resetToken, setResetToken] = useState('')
  const [copiedToken, setCopiedToken] = useState(false)
  const [newPassword, setNewPassword] = useState('')
  const [confirmNewPassword, setConfirmNewPassword] = useState('')

  const showExpiredBanner = sessionExpired || searchParams.get('expired') === '1'

  const redirectForRole = (role) => {
    if (role === 'driver') navigate('/driver')
    else if (role === 'admin') navigate('/admin')
    else navigate('/dashboard')
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    setPendingInfo(null)
    try {
      const data = await login(email, password)
      addToast(`Welcome back, ${data.user.name}!`, 'success')
      redirectForRole(data.user.role)
    } catch (err) {
      const payload = err.response?.data || {}
      if (payload.registration_status) {
        setPendingInfo(payload)
      }
      addToast(payload.error || 'Sign in failed.', 'error')
    } finally {
      setLoading(false)
    }
  }

  const resetPasswordState = (targetStep = 0) => {
    setResetStep(targetStep)
    setResetInfo(null)
    setResetError('')
    setResetToken('')
    setCopiedToken(false)
    setNewPassword('')
    setConfirmNewPassword('')
  }

  const handleCopyToken = async () => {
    if (!resetInfo?.dev_reset_token) return
    try {
      await navigator.clipboard.writeText(resetInfo.dev_reset_token)
      setCopiedToken(true)
      addToast('Reset token copied to clipboard.', 'success')
      setTimeout(() => setCopiedToken(false), 2000)
    } catch {
      addToast('Select and copy the token manually.', 'info')
    }
  }

  const handleRequestReset = async (e) => {
    e.preventDefault()
    const cleanEmail = email.trim().toLowerCase()
    setLoading(true)
    setResetError('')
    setResetInfo(null)
    setResetToken('')
    setCopiedToken(false)
    try {
      const { data } = await api.post('/auth/request-password-reset', { email: cleanEmail })
      setEmail(cleanEmail)
      setResetInfo(data)
      if (data.delivery_mode === 'not_found_dev' || data.delivery_mode === 'smtp_not_configured') {
        const msg = data.error || data.message || 'Could not generate reset token.'
        setResetError(msg)
        addToast(msg, 'error')
        return
      }
      if (data.dev_reset_token) {
        setResetToken(data.dev_reset_token)
        addToast('Single-use reset token generated and filled below.', 'success')
      } else if (data.delivery_mode === 'smtp_email') {
        addToast('Reset token sent to your email address.', 'success')
      } else {
        addToast(data.message || 'Reset request processed.', 'info')
      }
      setResetStep(2)
    } catch (err) {
      const payload = err.response?.data || {}
      const msg = payload.error || 'Could not process reset request.'
      setResetInfo(payload.delivery_mode ? payload : null)
      setResetError(msg)
      addToast(msg, 'error')
    } finally {
      setLoading(false)
    }
  }

  const handleConfirmReset = async (e) => {
    e.preventDefault()
    if (!resetToken.trim()) {
      addToast('Enter the single-use reset token first.', 'error')
      return
    }
    if (newPassword.length < 8) {
      addToast('Password must be at least 8 characters long.', 'error')
      return
    }
    if (newPassword !== confirmNewPassword) {
      addToast('Passwords do not match.', 'error')
      return
    }
    setLoading(true)
    try {
      const { data } = await api.post('/auth/reset-password', {
        email: email.trim().toLowerCase(),
        token: resetToken.trim(),
        new_password: newPassword,
      })
      addToast(data.message || 'Password updated. You may now sign in.', 'success')
      resetPasswordState(0)
      setPassword('')
    } catch (err) {
      addToast(err.response?.data?.error || 'Invalid or expired reset token.', 'error')
    } finally {
      setLoading(false)
    }
  }

  return (
    <PublicSidebarLayout
      navItems={[
        { to: '/', label: 'Home', icon: Home },
        { to: '/login', label: 'Sign In', icon: LogIn },
        { to: '/registration-status', label: 'Application Status', icon: ClipboardList },
      ]}
      actions={[
        { to: '/register', label: 'Register', variant: 'primary' },
      ]}
    >
      <div className="flex-1 grid lg:grid-cols-2 items-center max-w-6xl w-full mx-auto px-4 sm:px-6 py-10 gap-10">
        <div className="hidden lg:flex flex-col gap-5">
          <div className="rounded-2xl p-8 bg-[#203B32] text-[#F2F5F1] shadow-soft space-y-5 border border-[#2E5246]">
            <RouteMindLogo size={28} light />
            <div className="space-y-3 py-4">
              <p className="font-serif text-3xl leading-snug text-[#F2F5F1]">
                Every depot coordinated.<br />Every delivery verified.
              </p>
              <p className="text-sm text-[#D3DDD7] leading-relaxed">
                Centralized logistics operations connecting approved Warehouse Managers, verified Drivers, Google OR-Tools routing, and verified deliveries.
              </p>
            </div>
            <div className="pt-4 border-t border-white/15 flex items-center gap-2 text-xs text-[#D3DDD7]">
              <ShieldCheck className="w-4 h-4 shrink-0 text-[#A5C6B4]" />
              HttpOnly cookie sessions · Double-submit CSRF · Three-role RBAC
            </div>
          </div>
        </div>

        <div className="rm-card p-7 sm:p-9 max-w-md w-full mx-auto">
          {showExpiredBanner && (
            <div className="mb-4 p-3 rounded-xl bg-[var(--rm-warning-bg)] border border-amber-400/50 text-xs font-semibold text-[var(--rm-warning-text)] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Your session has expired. Please sign in again.
            </div>
          )}

          {pendingInfo && (
            <div className="mb-4 p-3.5 rounded-xl bg-[var(--rm-info-bg)] border border-[var(--rm-border)] text-xs text-[var(--rm-info-text)] space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                <ClipboardList className="w-4 h-4" />
                Application status: {String(pendingInfo.registration_status).replace(/_/g, ' ')}
              </div>
              {pendingInfo.review_note && <p>Reviewer note: {pendingInfo.review_note}</p>}
              <Link to="/registration-status" className="underline font-semibold inline-block mt-1">
                Open Registration Status page →
              </Link>
            </div>
          )}

          <h1 className="text-3xl font-extrabold text-[var(--rm-text)]">
            {resetStep === 0 ? 'Sign in' : resetStep === 1 ? 'Reset password' : 'Set new password'}
          </h1>
          <p className="text-sm text-[var(--rm-text-muted)] mt-1 mb-6">
            {resetStep === 0
              ? 'Access your Admin, Warehouse Manager, or Driver workspace'
              : resetStep === 1
              ? 'Enter your registered email to receive a single-use reset token.'
              : 'Enter the reset token and choose a new password.'}
          </p>

          {resetStep === 0 && (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="rm-label" htmlFor="login-email">Email address</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[var(--rm-text-muted)] absolute left-3.5 top-3" />
                  <input id="login-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" className="rm-input pl-10" />
                </div>
              </div>
              <div>
                <label className="rm-label" htmlFor="login-password">Password</label>
                <PasswordInput
                  id="login-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  leftIcon={Lock}
                />
              </div>
              <div className="flex justify-end">
                <button type="button" onClick={() => resetPasswordState(1)} className="text-xs font-semibold text-[var(--rm-primary)] hover:underline">
                  Forgot password?
                </button>
              </div>
              <button type="submit" disabled={loading} className="rm-btn-primary w-full py-3">
                {loading ? 'Signing in...' : 'Sign in'}
              </button>
            </form>
          )}

          {resetStep === 1 && (
            <form onSubmit={handleRequestReset} className="space-y-4">
              {resetError && (
                <div className="p-3 rounded-xl bg-[var(--rm-warning-bg)] border border-amber-400/50 text-xs text-[var(--rm-warning-text)] space-y-1.5">
                  <div className="font-semibold flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{resetError}</span>
                  </div>
                  <div className="flex flex-wrap gap-3 pl-6 font-semibold">
                    {resetInfo?.delivery_mode === 'smtp_not_configured' ? (
                      <Link to="/login" onClick={() => resetPasswordState(0)} className="underline">Back to Sign In</Link>
                    ) : resetInfo?.registration_status ? (
                      <Link to="/registration-status" className="underline">Check Application Status →</Link>
                    ) : (
                      <>
                        <Link to="/register" className="underline">Register an account →</Link>
                        <Link to="/registration-status" className="underline">Application Status</Link>
                      </>
                    )}
                  </div>
                </div>
              )}
              <div>
                <label className="rm-label" htmlFor="reset-email">Registered email</label>
                <input
                  id="reset-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value)
                    if (resetError) setResetError('')
                  }}
                  className="rm-input"
                  placeholder="you@company.com"
                />
              </div>
              <button type="submit" disabled={loading} className="rm-btn-primary w-full py-3">
                {loading ? 'Processing...' : 'Get Reset Token'}
              </button>
              <button type="button" onClick={() => resetPasswordState(0)} className="rm-btn-secondary w-full py-2.5">
                Back to Sign In
              </button>
            </form>
          )}

          {resetStep === 2 && (
            <form onSubmit={handleConfirmReset} className="space-y-4">
              {resetInfo?.dev_reset_token ? (
                <div className="p-3 rounded-xl bg-[var(--rm-warning-bg)] border border-amber-400/50 text-xs text-[var(--rm-warning-text)] space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <b>Single-use dev reset token (valid 30 min)</b>
                    <button
                      type="button"
                      onClick={handleCopyToken}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-amber-500/40 font-semibold hover:bg-black/5"
                    >
                      {copiedToken ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedToken ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <code className="block break-all font-mono select-all">{resetInfo.dev_reset_token}</code>
                  <p className="opacity-90">SMTP is not configured locally, so this token is auto-filled below (hidden in production).</p>
                </div>
              ) : resetInfo?.delivery_mode === 'smtp_email' ? (
                <div className="p-3 rounded-xl bg-[var(--rm-info-bg)] border border-[var(--rm-border)] text-xs text-[var(--rm-info-text)]">
                  A single-use reset token was sent to <b>{email}</b> (valid 30 minutes). Check your inbox and spam folder.
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-[var(--rm-info-bg)] border border-[var(--rm-border)] text-xs text-[var(--rm-info-text)]">
                  If an active account exists for <b>{email}</b> and email delivery is configured, a single-use reset token has been sent.
                </div>
              )}
              <div>
                <label className="rm-label" htmlFor="reset-token">Reset token</label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[var(--rm-text-muted)] absolute left-3.5 top-3" />
                  <input
                    id="reset-token"
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    autoComplete="one-time-code"
                    className="rm-input pl-10"
                    placeholder="Paste single-use token"
                  />
                </div>
              </div>
              <div>
                <label className="rm-label" htmlFor="reset-new-pw">New password (min 8 chars)</label>
                <PasswordInput id="reset-new-pw" required minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" />
              </div>
              <div>
                <label className="rm-label" htmlFor="reset-confirm-pw">Confirm new password</label>
                <PasswordInput id="reset-confirm-pw" required minLength={8} value={confirmNewPassword} onChange={(e) => setConfirmNewPassword(e.target.value)} autoComplete="new-password" />
              </div>
              <button type="submit" disabled={loading} className="rm-btn-primary w-full py-3">
                {loading ? 'Updating...' : 'Update Password'}
              </button>
              <button type="button" onClick={() => resetPasswordState(1)} className="rm-btn-secondary w-full py-2.5">
                Change Email / Request New Token
              </button>
              <button type="button" onClick={() => resetPasswordState(0)} className="w-full py-2 text-xs font-semibold text-[var(--rm-text-muted)] hover:underline">
                Back to Sign In
              </button>
            </form>
          )}

          {resetStep === 0 && (
            <div className="mt-6 pt-5 border-t border-[var(--rm-border)] text-center space-y-2 text-xs text-[var(--rm-text-muted)]">
              <p>Need an account?</p>
              <div className="flex items-center justify-center gap-4 font-semibold">
                <Link to="/register?role=warehouse_manager" className="text-[var(--rm-primary)] hover:underline">Register as Warehouse Manager</Link>
                <span>·</span>
                <Link to="/register?role=driver" className="text-[var(--rm-primary)] hover:underline">Register as Driver</Link>
              </div>
              <p className="pt-1">
                <Link to="/registration-status" className="underline">Check pending registration status</Link>
              </p>
            </div>
          )}
        </div>
      </div>
    </PublicSidebarLayout>
  )
}
