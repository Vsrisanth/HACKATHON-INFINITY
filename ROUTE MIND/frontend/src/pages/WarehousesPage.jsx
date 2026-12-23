import React, { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Building2, Plus, Truck, Edit2, Trash2, MapPin, Users, RefreshCw, AlertTriangle } from 'lucide-react'
import api from '../services/api'
import { StatusBadge, Modal, ConfirmDialog, EmptyState, SkeletonCard } from '../components/UIComponents'
import { RouteMap } from '../components/RouteMap'
import { CurrentLocationButton } from '../components/CurrentLocationButton'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'

const EMPTY_WH = {
  warehouse_code: '', name: '', locality: '', address: '', lat: 17.74, lng: 83.30,
  storage_capacity_kg: 10000, contact_phone: '', contact_email: '', status: 'active', color: '#203B32',
  assigned_manager_ids: [],
}

export default function WarehousesPage() {
  const { user, companyContextVersion } = useAuth()
  const { addToast } = useToast()
  const isAdmin = user?.role === 'admin'
  const [warehouses, setWarehouses] = useState([])
  const [managers, setManagers] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY_WH)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [picking, setPicking] = useState(false)

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const requests = [api.get('/warehouses')]
      if (isAdmin) {
        requests.push(api.get('/company/users'))
      }
      const results = await Promise.allSettled(requests)
      if (results[0].status === 'fulfilled') {
        setWarehouses(results[0].value.data.warehouses || [])
      } else {
        setLoadError(results[0].reason?.response?.data?.error || 'Could not load warehouses. Please retry.')
      }
      if (isAdmin && results[1]?.status === 'fulfilled') {
        const wms = (results[1].value.data.users || []).filter((u) => u.role === 'warehouse_manager' && u.is_active !== false)
        setManagers(wms)
      }
    } finally {
      setLoading(false)
    }
  }, [isAdmin])

  useEffect(() => {
    setLoading(true)
    load()
  }, [load, companyContextVersion])

  useEffect(() => {
    const refresh = () => { load() }
    const onVisibility = () => { if (!document.hidden) load() }
    window.addEventListener('focus', refresh)
    window.addEventListener('rm:warehouse-updated', refresh)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('rm:warehouse-updated', refresh)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [load])

  const openCreate = () => {
    setEditing(null)
    setForm({
      ...EMPTY_WH,
      assigned_manager_ids: managers.length === 1 ? [managers[0].id] : [],
    })
    setModalOpen(true)
  }

  const openEdit = (w) => {
    setEditing(w)
    setForm({
      ...EMPTY_WH,
      ...w,
      assigned_manager_ids: Array.isArray(w.assigned_manager_ids)
        ? w.assigned_manager_ids
        : (w.assigned_managers || []).map((m) => m.id).filter(Boolean),
    })
    setModalOpen(true)
  }

  const toggleManagerSelection = (uid) => {
    setForm((prev) => {
      const cur = prev.assigned_manager_ids || []
      return {
        ...prev,
        assigned_manager_ids: cur.includes(uid) ? cur.filter((id) => id !== uid) : [...cur, uid],
      }
    })
  }

  const handleSave = async (e) => {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    try {
      const payload = { ...form }
      if (!isAdmin) {
        delete payload.assigned_manager_ids
      }
      if (editing) {
        await api.put(`/warehouses/${editing.id}`, payload)
        addToast('Warehouse updated.', 'success')
      } else {
        await api.post('/warehouses', payload)
        addToast('Warehouse created.', 'success')
      }
      setModalOpen(false)
      window.dispatchEvent(new CustomEvent('rm:warehouse-updated'))
      await load()
    } catch (err) {
      addToast(err.response?.data?.error || 'Could not save warehouse.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (w) => {
    try {
      await api.delete(`/warehouses/${w.id}`)
      addToast('Warehouse deleted.', 'success')
      window.dispatchEvent(new CustomEvent('rm:warehouse-updated'))
      await load()
    } catch (err) {
      addToast(err.response?.data?.error || 'Cannot delete warehouse.', 'error')
    }
  }

  const toggleStatus = async (w) => {
    if (!isAdmin) return
    const next = w.status === 'active' ? 'inactive' : 'active'
    try {
      await api.put(`/warehouses/${w.id}`, { status: next })
      addToast(`${w.warehouse_code} marked ${next}.`, 'info')
      window.dispatchEvent(new CustomEvent('rm:warehouse-updated'))
      await load()
    } catch (err) {
      addToast(err.response?.data?.error || 'Status update failed.', 'error')
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--rm-text)] dark:text-white">
            {isAdmin ? 'Warehouses' : 'My Warehouses'}
          </h1>
          <p className="text-sm text-[#64746D] dark:text-[#AAB8B0]">
            {isAdmin
              ? 'Multi-depot hubs · Assign Warehouse Managers and click the map to pick coordinates'
              : 'Warehouses assigned to your account by the Central Admin'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => load()} className="rm-btn-secondary py-2 px-3 text-xs">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          {isAdmin && (
            <button onClick={openCreate} className="rm-btn-primary">
              <Plus className="w-4 h-4" /> Add warehouse
            </button>
          )}
        </div>
      </div>

      {loadError && (
        <div className="p-3.5 rounded-xl bg-[var(--rm-danger-bg)] border border-red-500/40 text-xs text-[var(--rm-danger-text)] flex items-center justify-between gap-3">
          <span className="flex items-center gap-2"><AlertTriangle className="w-4 h-4 shrink-0" /> {loadError}</span>
          <button type="button" onClick={() => load()} className="font-bold underline shrink-0">Retry</button>
        </div>
      )}

      {loading ? (
        <div className="grid lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 space-y-4">
            <SkeletonCard lines={3} />
            <SkeletonCard lines={3} />
          </div>
          <div className="lg:col-span-7"><SkeletonCard lines={6} /></div>
        </div>
      ) : warehouses.length === 0 ? (
        <EmptyState
          icon={Building2}
          title={isAdmin ? 'No warehouses yet' : 'No warehouses assigned yet'}
          description={
            isAdmin
              ? 'Register your first depot hub so vehicles and routes can start and return there.'
              : 'Ask your Central Admin to assign a company warehouse to your account.'
          }
          action={isAdmin ? <button onClick={openCreate} className="rm-btn-primary">Add warehouse</button> : null}
        />
      ) : (
        <div className="grid lg:grid-cols-12 gap-5 min-w-0">
          {/* Warehouse cards list matching Reference 04 */}
          <div className="lg:col-span-5 space-y-4 min-w-0">
            {warehouses.map((w) => (
              <div key={w.id} className="rm-card p-3.5 sm:p-4 flex gap-3 sm:gap-4 items-center min-w-0 overflow-hidden">
                <div
                  className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl flex flex-col items-center justify-center text-white font-extrabold shrink-0 shadow-sm"
                  style={{ background: w.status === 'inactive' ? '#94A3B8' : w.color || '#203B32' }}
                >
                  <Building2 className="w-6 h-6 sm:w-7 sm:h-7 mb-0.5" />
                  <span className="text-[11px] tracking-wider">{w.warehouse_code}</span>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <Link to={`/warehouses/${w.id}`} className="font-extrabold text-[var(--rm-text)] hover:text-[var(--rm-primary)] hover:underline truncate">
                      {w.warehouse_code} {w.locality || w.name}
                    </Link>
                    <div className="flex items-center gap-1">
                      <button onClick={() => openEdit(w)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-[#64746D] dark:text-[#AAB8B0]" title="Edit warehouse"><Edit2 className="w-3.5 h-3.5" /></button>
                      {isAdmin && (
                        <button onClick={() => setDeleteTarget(w)} className="p-1.5 rounded-lg hover:bg-red-50 text-red-500" title="Delete warehouse"><Trash2 className="w-3.5 h-3.5" /></button>
                      )}
                    </div>
                  </div>
                  <div className="text-xs text-[#64746D] dark:text-[#AAB8B0] truncate mt-0.5">{w.address || `${w.lat}, ${w.lng}`}</div>
                  <div className="flex flex-wrap items-center gap-2 mt-2.5">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#F0F2EC] dark:bg-[#222F28] text-[#203B32] dark:text-[#91B6A2] text-xs font-bold">
                      <Truck className="w-3 h-3" /> {w.vehicle_count ?? 0} trucks
                    </span>
                    {isAdmin ? (
                      <button onClick={() => toggleStatus(w)} title="Click to toggle active/closed">
                        <StatusBadge status={w.status} />
                      </button>
                    ) : (
                      <StatusBadge status={w.status} />
                    )}
                  </div>
                  <div className="text-[11px] text-[#64746D] dark:text-[#AAB8B0] mt-1.5">
                    Cap: {Number(w.storage_capacity_kg || 0).toLocaleString()} kg · Pending: {w.pending_orders ?? 0} orders
                  </div>
                  <div className="text-[11px] text-[#64746D] dark:text-[#AAB8B0] mt-0.5 flex items-center gap-1 truncate">
                    <Users className="w-3 h-3 shrink-0" />
                    <span className="truncate">
                      Managers:{' '}
                      {(w.assigned_managers || []).length > 0
                        ? (w.assigned_managers || []).map((m) => m.name || m.email).join(', ')
                        : 'Unassigned'}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="lg:col-span-7 rm-card p-3 min-w-0">
            <RouteMap
              warehouses={warehouses}
              height="440px"
              onMapClick={picking ? (pt) => {
                setForm((f) => ({ ...f, lat: pt.lat, lng: pt.lng }))
                setPicking(false)
                setModalOpen(true)
                addToast(`Picked coordinates: ${pt.lat}, ${pt.lng}`, 'info')
              } : null}
            />
            {picking && (
              <div className="mt-2 text-xs font-bold text-[#203B32] flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5" /> Click anywhere on the map to set warehouse coordinates.
              </div>
            )}
          </div>
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `Edit ${editing.warehouse_code}` : 'Add Warehouse'}>
        <form onSubmit={handleSave} className="grid grid-cols-2 gap-3.5">
          <div>
            <label className="rm-label">Code *</label>
            <input required disabled={!!editing} value={form.warehouse_code} onChange={(e) => setForm({ ...form, warehouse_code: e.target.value })} className="rm-input" placeholder="W4" />
          </div>
          <div>
            <label className="rm-label">Name *</label>
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="rm-input" placeholder="Anakappalle Hub" />
          </div>
          <div className="col-span-2">
            <label className="rm-label">Address</label>
            <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="rm-input" />
          </div>
          <div>
            <label className="rm-label">Latitude *</label>
            <input type="number" step="any" required value={form.lat} onChange={(e) => setForm({ ...form, lat: Number(e.target.value) })} className="rm-input" />
          </div>
          <div>
            <label className="rm-label">Longitude *</label>
            <input type="number" step="any" required value={form.lng} onChange={(e) => setForm({ ...form, lng: Number(e.target.value) })} className="rm-input" />
          </div>
          <div className="col-span-2 flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => { setModalOpen(false); setPicking(true) }} className="rm-btn-secondary flex-1 py-2 text-xs">
              <MapPin className="w-3.5 h-3.5 text-[#203B32]" /> Pick coordinates on map
            </button>
            <CurrentLocationButton
              compact
              onLocation={(loc) => {
                setForm((f) => ({
                  ...f,
                  lat: loc.lat,
                  lng: loc.lng,
                  ...(loc.address ? { address: loc.address } : {}),
                  ...(loc.locality ? { locality: loc.locality } : {}),
                }))
                addToast(loc.geocodeError ? 'Coordinates detected. Enter address manually.' : 'Warehouse location updated from GPS.', loc.geocodeError ? 'warning' : 'success')
              }}
            />
          </div>
          <div>
            <label className="rm-label">Storage capacity (kg)</label>
            <input type="number" value={form.storage_capacity_kg} onChange={(e) => setForm({ ...form, storage_capacity_kg: Number(e.target.value) })} className="rm-input" />
          </div>
          <div>
            <label className="rm-label">Status</label>
            <select disabled={!isAdmin} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="rm-input">
              <option value="active">Active</option>
              <option value="inactive">Inactive (Closed)</option>
            </select>
          </div>
          <div>
            <label className="rm-label">Contact phone</label>
            <input value={form.contact_phone} onChange={(e) => setForm({ ...form, contact_phone: e.target.value })} className="rm-input" />
          </div>
          <div>
            <label className="rm-label">Marker color</label>
            <input type="color" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} className="w-full h-10 rounded-xl border border-slate-200 cursor-pointer" />
          </div>
          {isAdmin && (
            <div className="col-span-2">
              <label className="rm-label">Assign Warehouse Managers</label>
              {managers.length === 0 ? (
                <p className="text-xs text-[var(--rm-text-muted)]">No active Warehouse Managers in this company yet.</p>
              ) : (
                <div className="space-y-1.5 p-2.5 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-alt)]/50 max-h-32 overflow-y-auto">
                  {managers.map((m) => (
                    <label key={m.id} className="flex items-center gap-2 text-xs font-medium text-[var(--rm-text)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={(form.assigned_manager_ids || []).includes(m.id)}
                        onChange={() => toggleManagerSelection(m.id)}
                      />
                      <span className="truncate">{m.name} ({m.email})</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="rm-btn-secondary">Cancel</button>
            <button type="submit" disabled={saving} className="rm-btn-primary">{saving ? 'Saving...' : 'Save warehouse'}</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => handleDelete(deleteTarget)}
        title="Delete warehouse?"
        message={`Are you sure you want to delete ${deleteTarget?.name}? Warehouses with active vehicles cannot be deleted.`}
        confirmText="Delete"
        danger
      />
    </div>
  )
}
