import React, { useEffect, useState } from 'react'
import { Users, Plus, CheckCircle2, Circle, ArrowRight, ShieldCheck, Clock, XCircle, UserCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import api, { getSelectedCompanyHeader } from '../services/api'
import { StatusBadge, Modal } from '../components/UIComponents'
import { PasswordInput } from '../components/PasswordInput'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'

const EMPTY_USER = {
  name: '', email: '', password: '', role: 'warehouse_manager', assigned_warehouses: [], driver_id: '',
}

const formatRegDate = (value) => {
  if (!value) return '—'
  const dt = new Date(value)
  return Number.isNaN(dt.getTime()) ? String(value).slice(0, 10) : dt.toLocaleDateString()
}

export default function UsersPage() {
  const { user, company } = useAuth()
  const { addToast } = useToast()
  const isAdmin = user?.role === 'admin'
  const [users, setUsers] = useState([])
  const [drivers, setDrivers] = useState([])
  const [waitingDrivers, setWaitingDrivers] = useState([])
  const [approvedDrivers, setApprovedDrivers] = useState([])
  const [rejectedDrivers, setRejectedDrivers] = useState([])
  const [warehouses, setWarehouses] = useState([])
  const [setup, setSetup] = useState(null)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY_USER)
  const [approveTarget, setApproveTarget] = useState(null)
  const [approveWarehouse, setApproveWarehouse] = useState('')
  const [approveNote, setApproveNote] = useState('')
  const [rejectTarget, setRejectTarget] = useState(null)
  const [rejectReason, setRejectReason] = useState('')
  const [actionBusy, setActionBusy] = useState(false)
  const [savingUser, setSavingUser] = useState(false)

  const refreshDrivers = async () => {
    try {
      const { data } = await api.get('/drivers')
      setDrivers(data.drivers || [])
    } catch (err) {
      addToast(err.response?.data?.error || 'Could not refresh approved drivers.', 'error')
    }
  }

  const load = async () => {
    const reqs = [
      api.get('/drivers'),
      api.get('/warehouses'),
      api.get('/company/setup-status'),
    ]
    if (isAdmin) {
      reqs.push(api.get('/company/users'))
      reqs.push(api.get('/company/driver-overview'))
    }
    const results = await Promise.allSettled(reqs)
    const [dRes, wRes, sRes, uRes, ovRes] = results

    let fetchedDrivers = []
    if (dRes.status === 'fulfilled') {
      fetchedDrivers = dRes.value.data.drivers || []
      setDrivers(fetchedDrivers)
    } else {
      addToast(dRes.reason?.response?.data?.error || 'Could not load drivers.', 'error')
    }

    if (wRes.status === 'fulfilled') {
      setWarehouses(wRes.value.data.warehouses || [])
    }
    if (sRes.status === 'fulfilled') {
      setSetup(sRes.value.data)
    }

    if (isAdmin) {
      if (uRes?.status === 'fulfilled') {
        setUsers(uRes.value.data.users || [])
      } else if (uRes?.status === 'rejected') {
        addToast(uRes.reason?.response?.data?.error || 'Could not load team logins.', 'error')
      }
      if (ovRes?.status === 'fulfilled') {
        setWaitingDrivers(ovRes.value.data.waiting_list || [])
        setApprovedDrivers(ovRes.value.data.approved_drivers || [])
        setRejectedDrivers(ovRes.value.data.rejected_drivers || [])
      }
    } else {
      // Read-only view for Warehouse Manager derived strictly from scoped /api/drivers (no admin 403s)
      setUsers([])
      setWaitingDrivers(
        fetchedDrivers
          .filter((d) => String(d.verification_status || 'pending').toLowerCase() === 'pending')
          .map((d) => ({ ...d, source: 'driver_profile', status: 'pending' }))
      )
      setApprovedDrivers(
        fetchedDrivers
          .filter((d) => String(d.verification_status || '').toLowerCase() === 'verified')
          .map((d) => ({ ...d, status: 'approved' }))
      )
      setRejectedDrivers(
        fetchedDrivers
          .filter((d) => String(d.verification_status || '').toLowerCase() === 'rejected')
          .map((d) => ({ ...d, source: 'driver_profile', status: 'rejected', review_note: d.verification_note || '' }))
      )
    }
  }

  useEffect(() => { load() }, [company?.id, isAdmin])

  const toggleWh = (wid) => {
    setForm((f) => ({
      ...f,
      assigned_warehouses: f.assigned_warehouses.includes(wid)
        ? f.assigned_warehouses.filter((x) => x !== wid)
        : [...f.assigned_warehouses, wid],
    }))
  }

  const openCreate = () => {
    setEditing(null)
    setForm(EMPTY_USER)
    setOpen(true)
    refreshDrivers()
  }

  const openLinkDriverLogin = (d) => {
    setEditing(null)
    setForm({
      name: d.name || '',
      email: d.email || '',
      password: '',
      role: 'driver',
      assigned_warehouses: d.warehouse_id ? [d.warehouse_id] : [],
      driver_id: d.id,
    })
    setOpen(true)
    refreshDrivers()
  }

  const openEdit = (u) => {
    setEditing(u)
    setForm({
      name: u.name,
      email: u.email,
      password: '',
      role: u.role,
      assigned_warehouses: u.assigned_warehouses || [],
      driver_id: u.driver_id || '',
      is_active: u.is_active !== false,
    })
    setOpen(true)
    refreshDrivers()
  }

  const handleSave = async (e) => {
    e.preventDefault()
    if (savingUser) return
    setSavingUser(true)
    try {
      if (editing) {
        await api.put(`/company/users/${editing.id}`, {
          name: form.name,
          role: form.role,
          assigned_warehouses: form.assigned_warehouses,
          driver_id: form.driver_id || null,
          is_active: form.is_active,
        })
        addToast('User updated.', 'success')
      } else {
        await api.post('/company/users', form)
        addToast(form.role === 'driver' && form.driver_id ? 'Driver login created and linked.' : 'Team login created.', 'success')
      }
      setOpen(false)
      setEditing(null)
      setForm(EMPTY_USER)
      await load()
    } catch (err) {
      addToast(err.response?.data?.error || 'Could not save user.', 'error')
    } finally {
      setSavingUser(false)
    }
  }

  const openApproveModal = (item) => {
    setApproveTarget(item)
    setApproveWarehouse(item.warehouse_id || warehouses.find((w) => w.status === 'active')?.id || warehouses[0]?.id || '')
    setApproveNote('')
  }

  const handleApproveDriver = async (e) => {
    e.preventDefault()
    if (!approveTarget) return
    setActionBusy(true)
    try {
      if (approveTarget.source === 'registration') {
        const companyId = company?.id || company?._id || getSelectedCompanyHeader()
        if (!companyId || !approveWarehouse) {
          addToast('Select a warehouse before approving this driver.', 'error')
          setActionBusy(false)
          return
        }
        const { data } = await api.post(`/admin/registrations/${approveTarget.id}/approve`, {
          company_id: companyId,
          warehouse_id: approveWarehouse,
          note: approveNote || 'Approved by central Admin.',
        })
        addToast(data.message || `${approveTarget.name} approved.`, 'success')
      } else {
        const { data } = await api.post(`/drivers/${approveTarget.id}/verify`, {
          status: 'verified',
          note: approveNote || 'Approved by central Admin.',
        })
        addToast(data.message || `${approveTarget.name} approved.`, 'success')
      }
      setApproveTarget(null)
      setApproveWarehouse('')
      setApproveNote('')
      await load()
    } catch (err) {
      addToast(err.response?.data?.error || 'Could not approve driver.', 'error')
    } finally {
      setActionBusy(false)
    }
  }

  const handleRejectDriver = async (e) => {
    e.preventDefault()
    if (!rejectTarget || !rejectReason.trim()) {
      addToast('A rejection reason is required.', 'error')
      return
    }
    setActionBusy(true)
    try {
      if (rejectTarget.source === 'registration') {
        await api.post(`/admin/registrations/${rejectTarget.id}/reject`, { reason: rejectReason.trim() })
      } else {
        await api.post(`/drivers/${rejectTarget.id}/verify`, { status: 'rejected', reason: rejectReason.trim() })
      }
      addToast(`Rejected ${rejectTarget.name}. History preserved.`, 'warning')
      setRejectTarget(null)
      setRejectReason('')
      await load()
    } catch (err) {
      addToast(err.response?.data?.error || 'Could not reject driver.', 'error')
    } finally {
      setActionBusy(false)
    }
  }

  const activeUsers = users.filter((u) => !(u.role === 'driver' && u.driver_approval_status === 'rejected'))
  const linkableDrivers = drivers.filter((d) => {
    const isApproved = String(d.verification_status || '').toLowerCase() === 'verified'
    const isUnlinked = !d.linked_login_email
    const isCurrentEdit = Boolean(editing && editing.driver_id && String(d.id) === String(editing.driver_id))
    return (isApproved && isUnlinked) || isCurrentEdit
  })

  return (
    <div className="space-y-5 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--rm-text)] dark:text-white flex items-center gap-2">
            <Users className="w-7 h-7 text-[#203B32] dark:text-[#91B6A2] dark:text-teal-400 shrink-0" /> Team & Logins
          </h1>
          <p className="text-sm text-[#64746D] dark:text-[#AAB8B0]">Link driver accounts to driver profiles and assign warehouse managers to authorized depots</p>
        </div>
        {isAdmin && (
          <button onClick={openCreate} className="rm-btn-primary">
            <Plus className="w-4 h-4" /> Add login
          </button>
        )}
      </div>

      {!isAdmin && (
        <div className="p-3.5 rounded-xl bg-[var(--rm-info-bg)] border border-[var(--rm-border)] text-xs text-[var(--rm-info-text)] flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>Viewing warehouse drivers in read-only mode. Creating, approving/rejecting, and linking login accounts requires the <b>Central Admin</b> login.</span>
        </div>
      )}

      {/* Live Company Setup Checklist */}
      {setup && (
        <div className="rm-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-extrabold text-sm text-[var(--rm-text)] dark:text-white">
              <ShieldCheck className="w-4 h-4 text-[#203B32] dark:text-[#91B6A2]" />
              Workspace Setup ({setup.complete_count}/{setup.total_steps} complete)
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {setup.steps.map((s) => (
              <Link
                key={s.key}
                to={s.path}
                className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 transition ${
                  s.done
                    ? 'bg-emerald-50/60 border-emerald-200 text-emerald-900 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200'
                    : 'bg-amber-50/60 border-amber-200 text-amber-900 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-200 hover:border-amber-400'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {s.done ? <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" /> : <Circle className="w-4 h-4 shrink-0 text-amber-600" />}
                  <span className="font-semibold truncate">{s.label}</span>
                </div>
                <ArrowRight className="w-3.5 h-3.5 shrink-0 opacity-60" />
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Driver Waiting List */}
      <div className="rm-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--rm-border)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-extrabold text-sm text-[var(--rm-text)] dark:text-white">
            <Clock className="w-4 h-4 text-amber-600" />
            Driver Waiting List ({waitingDrivers.length})
          </div>
          <span className="text-xs text-[#64746D] dark:text-[#AAB8B0]">Pending driver registrations &amp; profiles awaiting Admin approval</span>
        </div>
        {waitingDrivers.length === 0 ? (
          <div className="px-5 py-6 text-xs text-[var(--rm-text-muted)]">No pending drivers waiting for approval.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[760px]">
              <thead className="bg-slate-50 dark:bg-[#222F28]/70 text-xs font-bold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#303D35]">
                <tr>
                  <th className="px-4 py-3 text-left">Driver</th>
                  <th className="px-4 py-3 text-left">Email &amp; Phone</th>
                  <th className="px-4 py-3 text-left">Registered</th>
                  <th className="px-4 py-3 text-left">Source</th>
                  <th className="px-4 py-3 text-left">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {waitingDrivers.map((d) => (
                  <tr key={`${d.source}-${d.id}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <div className="font-bold text-[var(--rm-text)] dark:text-white">{d.name}</div>
                      <div className="text-xs text-[#64746D] dark:text-[#AAB8B0]">{d.licence_number || 'No licence'}{d.warehouse_name ? ` · ${d.warehouse_name}` : ''}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="text-[var(--rm-text)] dark:text-slate-200">{d.email || '—'}</div>
                      <div className="text-[#64746D] dark:text-[#AAB8B0]">{d.phone || '—'}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#64746D] dark:text-[#AAB8B0] whitespace-nowrap">{formatRegDate(d.created_at)}</td>
                    <td className="px-4 py-3 text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {d.source === 'registration' ? 'Self-registered' : 'Driver profile'}
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={d.status} /></td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                      {isAdmin ? (
                        <>
                          <button onClick={() => openApproveModal(d)} className="rm-btn-primary py-1.5 px-3 text-xs">
                            <UserCheck className="w-3.5 h-3.5" /> Approve
                          </button>
                          <button onClick={() => { setRejectTarget(d); setRejectReason('') }} className="rm-btn-secondary py-1.5 px-3 text-xs text-[var(--rm-danger-text)]">
                            <XCircle className="w-3.5 h-3.5" /> Reject
                          </button>
                        </>
                      ) : (
                        <span className="text-xs text-[var(--rm-text-muted)]">Admin review required</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Approved Drivers */}
      <div className="rm-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--rm-border)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-extrabold text-sm text-[var(--rm-text)] dark:text-white">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            Approved Drivers ({approvedDrivers.length})
          </div>
          <Link to="/drivers" className="text-xs font-semibold text-[var(--rm-primary)] hover:underline">Manage Driver Profiles →</Link>
        </div>
        {approvedDrivers.length === 0 ? (
          <div className="px-5 py-6 text-xs text-[var(--rm-text-muted)]">No approved drivers yet. Approve pending drivers from the Waiting List above.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[760px]">
              <thead className="bg-slate-50 dark:bg-[#222F28]/70 text-xs font-bold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#303D35]">
                <tr>
                  <th className="px-4 py-3 text-left">Driver</th>
                  <th className="px-4 py-3 text-left">Email &amp; Phone</th>
                  <th className="px-4 py-3 text-left">Warehouse / Vehicle</th>
                  <th className="px-4 py-3 text-left">Registered</th>
                  <th className="px-4 py-3 text-left">Login</th>
                  <th className="px-4 py-3 text-left">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {approvedDrivers.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <Link to={`/drivers/${d.id}`} className="font-bold text-[var(--rm-text)] dark:text-white hover:underline">{d.name}</Link>
                      <div className="text-xs text-[#64746D] dark:text-[#AAB8B0]">{d.driver_code || d.employee_id || '—'}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="text-[var(--rm-text)] dark:text-slate-200">{d.email || '—'}</div>
                      <div className="text-[#64746D] dark:text-[#AAB8B0]">{d.phone || '—'}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300">
                      {d.warehouse_name || '—'} · {d.vehicle_code || 'Unassigned'}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#64746D] dark:text-[#AAB8B0] whitespace-nowrap">{formatRegDate(d.created_at)}</td>
                    <td className="px-4 py-3 text-xs">
                      {d.linked_login_email ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[var(--rm-text)] dark:text-slate-200">{d.linked_login_email}</span>
                          <StatusBadge status="active" />
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[var(--rm-warning-text)] font-semibold">Not linked</span>
                          {isAdmin && (
                            <button type="button" onClick={() => openLinkDriverLogin(d)} className="rm-btn-secondary py-1 px-2.5 text-[11px]">
                              Create &amp; Link Login
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3"><StatusBadge status="approved" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Users Table (Admin only) */}
      {isAdmin && (
      <div className="rm-card overflow-x-auto">
        <div className="px-5 py-4 border-b border-[var(--rm-border)] font-extrabold text-sm text-[var(--rm-text)] dark:text-white">
          Team Logins ({activeUsers.length})
        </div>
        <table className="w-full text-sm min-w-[680px]">
          <thead className="bg-slate-50 dark:bg-[#222F28]/70 text-xs font-bold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#303D35]">
            <tr>
              <th className="px-4 py-3 text-left">User</th>
              <th className="px-4 py-3 text-left">Role</th>
              <th className="px-4 py-3 text-left">Authorized Warehouses</th>
              <th className="px-4 py-3 text-left">Linked Driver</th>
              <th className="px-4 py-3 text-left">Status</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {activeUsers.map((u) => (
              <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="px-4 py-3">
                  <div className="font-bold text-[var(--rm-text)] dark:text-white">{u.name}</div>
                  <div className="text-xs text-[#64746D] dark:text-[#AAB8B0]">{u.email}</div>
                </td>
                <td className="px-4 py-3 capitalize text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {String(u.role).replace(/_/g, ' ')}
                </td>
                <td className="px-4 py-3 text-xs">
                  {u.role === 'driver'
                    ? <span className="text-[var(--rm-text-muted)]">Via assigned vehicle</span>
                    : u.warehouse_codes?.length
                    ? u.warehouse_codes.join(', ')
                    : <span className="text-[var(--rm-warning-text)] font-semibold">None assigned</span>}
                </td>
                <td className="px-4 py-3 text-xs">
                  {u.driver_code ? `${u.driver_code} — ${u.driver_name}` : u.role === 'driver' ? <span className="text-red-600 font-semibold">Unlinked</span> : '—'}
                </td>
                <td className="px-4 py-3">
                  <StatusBadge status={u.is_active === false ? 'inactive' : 'active'} />
                </td>
                <td className="px-4 py-3 text-right">
                  <button onClick={() => openEdit(u)} className="rm-btn-secondary py-1.5 px-3 text-xs">Edit</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}

      {/* Rejected Driver History */}
      {rejectedDrivers.length > 0 && (
        <div className="rm-card overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--rm-border)] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-extrabold text-sm text-[var(--rm-text)] dark:text-white">
              <XCircle className="w-4 h-4 text-red-600" />
              Rejected Driver History ({rejectedDrivers.length})
            </div>
            <span className="text-xs text-[#64746D] dark:text-[#AAB8B0]">Preserved for audit history · blocked from login &amp; assignment</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[680px]">
              <thead className="bg-slate-50 dark:bg-[#222F28]/70 text-xs font-bold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#303D35]">
                <tr>
                  <th className="px-4 py-3 text-left">Driver</th>
                  <th className="px-4 py-3 text-left">Email &amp; Phone</th>
                  <th className="px-4 py-3 text-left">Registered</th>
                  <th className="px-4 py-3 text-left">Reason</th>
                  <th className="px-4 py-3 text-left">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rejectedDrivers.map((d) => (
                  <tr key={`${d.source}-${d.id}`}>
                    <td className="px-4 py-3 font-bold text-[var(--rm-text)] dark:text-white">{d.name}</td>
                    <td className="px-4 py-3 text-xs">
                      <div>{d.email || '—'}</div>
                      <div className="text-[#64746D] dark:text-[#AAB8B0]">{d.phone || '—'}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#64746D] dark:text-[#AAB8B0] whitespace-nowrap">{formatRegDate(d.created_at)}</td>
                    <td className="px-4 py-3 text-xs text-[var(--rm-text-muted)]">{d.review_note || '—'}</td>
                    <td className="px-4 py-3"><StatusBadge status="rejected" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title={editing ? `Edit ${editing.email}` : 'Create Team Login'}>
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="rm-label">Full name *</label>
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="rm-input" />
          </div>
          {!editing && (
            <>
              <div>
                <label className="rm-label">Work email *</label>
                <input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="rm-input" />
              </div>
              <div>
                <label className="rm-label">Temporary password (min 8 chars) *</label>
                <PasswordInput required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" />
              </div>
            </>
          )}
          <div>
            <label className="rm-label">Role</label>
            <select
              value={form.role}
              onChange={(e) => {
                const nextRole = e.target.value
                setForm((f) => ({ ...f, role: nextRole, driver_id: nextRole === 'driver' ? f.driver_id : '' }))
                if (nextRole === 'driver') refreshDrivers()
              }}
              className="rm-input"
            >
              <option value="warehouse_manager">Warehouse manager</option>
              <option value="driver">Driver</option>
            </select>
          </div>
          {form.role === 'warehouse_manager' && (
            <div>
              <label className="rm-label">Authorized warehouses</label>
              <div className="flex flex-wrap gap-2">
                {warehouses.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => toggleWh(w.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                      form.assigned_warehouses.includes(w.id)
                        ? 'bg-[#203B32] text-white border-[#203B32]'
                        : 'bg-white dark:bg-[#222F28] border-slate-300 dark:border-[#303D35]'
                    }`}
                  >
                    {w.warehouse_code} — {w.locality}
                  </button>
                ))}
              </div>
            </div>
          )}
          {form.role === 'driver' && (
            <div>
              <label className="rm-label">Link to approved driver profile (unique)</label>
              <select
                value={form.driver_id}
                onChange={(e) => {
                  const pickedId = e.target.value
                  const picked = linkableDrivers.find((x) => x.id === pickedId)
                  setForm((f) => ({
                    ...f,
                    driver_id: pickedId,
                    name: !editing && !f.name && picked ? picked.name || '' : f.name,
                    email: !editing && !f.email && picked ? picked.email || '' : f.email,
                  }))
                }}
                className="rm-input"
              >
                <option value="">Select approved driver...</option>
                {linkableDrivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.driver_code || d.employee_id}) - {d.email || 'No email'}
                  </option>
                ))}
              </select>
              {linkableDrivers.length === 0 && (
                <p className="text-[11px] text-[var(--rm-warning-text)] mt-1">
                  No approved, unlinked driver profiles available. Approve a driver from the Waiting List first.
                </p>
              )}
            </div>
          )}
          {editing && (
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={form.is_active !== false} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
              Account active
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpen(false)} className="rm-btn-secondary">Cancel</button>
            <button type="submit" disabled={savingUser} className="rm-btn-primary">{savingUser ? 'Saving...' : 'Save'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={!!approveTarget} onClose={() => setApproveTarget(null)} title={`Approve Driver: ${approveTarget?.name || ''}`} maxWidth="max-w-md">
        <form onSubmit={handleApproveDriver} className="space-y-3.5 text-sm">
          <div className="text-xs text-[var(--rm-text-muted)] space-y-0.5">
            <div>Email: <b className="text-[var(--rm-text)]">{approveTarget?.email || '—'}</b></div>
            <div>Phone: <b className="text-[var(--rm-text)]">{approveTarget?.phone || '—'}</b></div>
            <div>Licence: <b className="text-[var(--rm-text)]">{approveTarget?.licence_number || '—'}</b> (Exp: {approveTarget?.licence_expiry_date || '—'})</div>
          </div>
          {approveTarget?.source === 'registration' && (
            <div>
              <label className="rm-label">Assign warehouse *</label>
              <select required value={approveWarehouse} onChange={(e) => setApproveWarehouse(e.target.value)} className="rm-input">
                <option value="">Select warehouse...</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>{w.name} ({w.warehouse_code})</option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="rm-label">Approval note (optional)</label>
            <textarea rows={2} value={approveNote} onChange={(e) => setApproveNote(e.target.value)} className="rm-input" placeholder="Manual review completed." />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setApproveTarget(null)} className="rm-btn-secondary">Cancel</button>
            <button type="submit" disabled={actionBusy} className="rm-btn-primary">{actionBusy ? 'Approving...' : 'Confirm Approval'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={!!rejectTarget} onClose={() => { setRejectTarget(null); setRejectReason('') }} title={`Reject Driver: ${rejectTarget?.name || ''}`} maxWidth="max-w-md">
        <form onSubmit={handleRejectDriver} className="space-y-3.5">
          <label className="rm-label">Rejection reason *</label>
          <textarea required rows={3} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} className="rm-input" placeholder="e.g., Incomplete licence details..." />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => { setRejectTarget(null); setRejectReason('') }} className="rm-btn-secondary">Cancel</button>
            <button type="submit" disabled={actionBusy} className="rm-btn-primary">{actionBusy ? 'Rejecting...' : 'Confirm Rejection'}</button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
