import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Package, Truck, Route as RouteIcon, Send, MapPin, AlertTriangle, Wrench } from 'lucide-react'
import api from '../services/api'
import { KpiCard, StatusBadge, EmptyState, Modal } from '../components/UIComponents'
import { TruckIllustration } from '../components/TruckIllustration'
import { useToast } from '../context/ToastContext'

export default function DispatchBoardPage() {
  const { addToast } = useToast()
  const [routes, setRoutes] = useState([])
  const [vehicles, setVehicles] = useState([])
  const [drivers, setDrivers] = useState([])
  const [loading, setLoading] = useState(true)
  const [dispatchErrors, setDispatchErrors] = useState([])
  const [dispatchingAll, setDispatchingAll] = useState(false)
  const [busyRouteId, setBusyRouteId] = useState('')
  const [assignTarget, setAssignTarget] = useState(null)
  const [assignForm, setAssignForm] = useState({ vehicle_id: '', driver_id: '', sync_driver_vehicle: false })
  const [savingAssign, setSavingAssign] = useState(false)

  const load = async () => {
    try {
      const [rRes, vRes, dRes] = await Promise.all([
        api.get('/routes'),
        api.get('/vehicles'),
        api.get('/drivers'),
      ])
      setRoutes(rRes.data.routes || [])
      setVehicles(vRes.data.vehicles || [])
      setDrivers(dRes.data.drivers || [])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    const refresh = () => { load() }
    const onVisibility = () => { if (!document.hidden) load() }
    window.addEventListener('focus', refresh)
    window.addEventListener('rm:vehicle-status-changed', refresh)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('rm:vehicle-status-changed', refresh)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  const showDispatchFailure = (err, fallback) => {
    const payload = err.response?.data || {}
    const list = Array.isArray(payload.errors) && payload.errors.length > 0
      ? payload.errors
      : [payload.error || fallback]
    setDispatchErrors(list)
    addToast(list[0] || payload.error || fallback, 'error')
  }

  const handleDispatchAll = async () => {
    if (dispatchingAll) return
    setDispatchingAll(true)
    setDispatchErrors([])
    try {
      const { data } = await api.post('/routes/dispatch-all')
      addToast(data.message, 'success')
      if (data.warnings?.length) {
        addToast(data.warnings[0], 'warning')
      }
      await load()
    } catch (err) {
      showDispatchFailure(err, 'Could not dispatch fleet.')
    } finally {
      setDispatchingAll(false)
    }
  }

  const handleDispatchSingle = async (r) => {
    if (busyRouteId) return
    setBusyRouteId(r.id)
    setDispatchErrors([])
    try {
      const { data } = await api.post(`/routes/${r.id}/dispatch`)
      addToast(data.message, 'success')
      if (data.warnings?.length) {
        addToast(data.warnings[0], 'warning')
      }
      await load()
    } catch (err) {
      showDispatchFailure(err, 'Dispatch failed.')
    } finally {
      setBusyRouteId('')
    }
  }

  const openFixAssignment = (r) => {
    setAssignTarget(r)
    setAssignForm({
      vehicle_id: r.vehicle_id || '',
      driver_id: r.driver_id || '',
      sync_driver_vehicle: false,
    })
  }

  const handleSaveAssignment = async (e) => {
    e.preventDefault()
    if (!assignTarget || savingAssign) return
    setSavingAssign(true)
    try {
      const { data } = await api.post(`/routes/${assignTarget.id}/reassign`, {
        vehicle_id: assignForm.vehicle_id,
        driver_id: assignForm.driver_id || null,
        sync_driver_vehicle: assignForm.sync_driver_vehicle,
      })
      addToast(data.message || 'Assignment updated.', 'success')
      setAssignTarget(null)
      setDispatchErrors([])
      await load()
    } catch (err) {
      addToast(err.response?.data?.error || 'Could not update assignment.', 'error')
    } finally {
      setSavingAssign(false)
    }
  }

  const totalOrders = routes.reduce((s, r) => s + (r.stop_count || 0), 0)
  const totalDist = routes.reduce((s, r) => s + (r.distance_km || 0), 0).toFixed(1)
  const whVehicles = assignTarget
    ? vehicles.filter((v) => String(v.warehouse_id || '') === String(assignTarget.warehouse_id || '') && ['available', 'assigned'].includes(v.status))
    : []
  const eligibleDrivers = assignTarget
    ? drivers.filter(
        (d) =>
          d.verification_status === 'verified' &&
          !d.licence_expired &&
          !d.on_approved_rest &&
          ['available', 'assigned', 'on_duty'].includes(String(d.availability || '').toLowerCase()) &&
          String(d.warehouse_id || '') === String(assignTarget.warehouse_id || '')
      )
    : []
  const selectedDriverObj = eligibleDrivers.find((d) => d.id === assignForm.driver_id)
  const needsDriverSync = Boolean(
    selectedDriverObj &&
    selectedDriverObj.vehicle_id &&
    String(selectedDriverObj.vehicle_id) !== String(assignForm.vehicle_id || '')
  )

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--rm-text)] dark:text-white">Dispatch board</h1>
          <p className="text-sm text-[#64746D] dark:text-[#AAB8B0]">Review truck assignments, loads, and dispatch fleet routes</p>
        </div>
        <button onClick={handleDispatchAll} disabled={dispatchingAll || !routes.some((r) => r.status === 'planned')} className="rm-btn-primary px-6 py-3 shadow-soft">
          <Send className="w-4 h-4" /> {dispatchingAll ? 'Dispatching...' : 'Dispatch all'}
        </button>
      </div>

      {dispatchErrors.length > 0 && (
        <div className="p-4 rounded-xl bg-[var(--rm-danger-bg)] border border-red-500/40 text-xs text-[var(--rm-danger-text)] space-y-1.5">
          <div className="font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Dispatch verification failed. Resolve these issues before dispatching:
          </div>
          <ul className="list-disc pl-6 space-y-0.5">
            {dispatchErrors.map((msg, idx) => (
              <li key={idx}>{msg}</li>
            ))}
          </ul>
        </div>
      )}

      {/* KPI Strip matching Reference 09 */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard icon={Package} label="Orders assigned" value={totalOrders} accent="blue" />
        <KpiCard icon={Truck} label="Active trucks" value={routes.length} accent="green" />
        <KpiCard icon={RouteIcon} label="Total route distance" value={`${totalDist} km`} accent="slate" />
      </div>

      {!loading && routes.length === 0 ? (
        <EmptyState icon={Truck} title="No planned routes yet" description="Run the OR-Tools optimizer from the Routes page first." />
      ) : (
        <div className="rm-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-[#222F28]/70 text-xs font-bold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#303D35]">
              <tr>
                <th className="px-4 py-3 text-left">Truck</th>
                <th className="px-4 py-3 text-left">Depot</th>
                <th className="px-4 py-3 text-left">Orders</th>
                <th className="px-4 py-3 text-left">Load</th>
                <th className="px-4 py-3 text-left">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {routes.map((r) => (
                <tr key={r.id || r.vehicle_code} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <TruckIllustration color={r.color} code={r.vehicle_code} className="w-20 h-11 shrink-0" />
                      <div>
                        <div className="font-extrabold text-[var(--rm-text)] dark:text-white">{r.vehicle_code}</div>
                        <div className="text-[11px] text-[#64746D] dark:text-[#AAB8B0]">{r.driver_name || 'Unassigned'}</div>
                        {r.driver_id && !r.driver_login_linked && (
                          <Link to="/users" className="text-[10px] font-semibold text-[var(--rm-warning-text)] hover:underline block">
                            Login not linked →
                          </Link>
                        )}
                      </div>
                    </div>
                    {r.validation_issues?.length > 0 && (
                      <div className="mt-2 p-2 rounded-lg bg-[var(--rm-warning-bg)] text-[var(--rm-warning-text)] text-[11px] space-y-0.5 max-w-xs">
                        {r.validation_issues.map((iss, i) => (
                          <div key={i} className="flex items-start gap-1">
                            <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                            <span>{iss}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" /> {r.warehouse_name}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-bold"><Package className="w-3.5 h-3.5 inline mr-1 text-slate-400" />{r.stop_count}</td>
                  <td className="px-4 py-3 min-w-[200px]">
                    <div className="text-xs font-bold mb-1">{r.assigned_weight_kg} / {r.max_weight_kg} kg ({r.utilization_pct}%)</div>
                    <div className="h-2.5 bg-slate-100 dark:bg-[#222F28] rounded-full overflow-hidden">
                      <div className="h-full bg-[#203B32] rounded-full" style={{ width: `${Math.min(100, r.utilization_pct || 0)}%` }} />
                    </div>
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={r.status === 'planned' ? 'ready' : r.status} /></td>
                  <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                    {r.status === 'planned' && (
                      <>
                        <button onClick={() => openFixAssignment(r)} className="rm-btn-secondary py-1.5 px-3 text-xs">
                          <Wrench className="w-3.5 h-3.5" /> Fix Assignment
                        </button>
                        <button
                          onClick={() => handleDispatchSingle(r)}
                          disabled={busyRouteId === r.id}
                          className="rm-btn-primary py-1.5 px-3 text-xs"
                        >
                          {busyRouteId === r.id ? 'Dispatching...' : 'Dispatch'}
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={!!assignTarget} onClose={() => setAssignTarget(null)} title={`Fix Assignment: ${assignTarget?.vehicle_code || ''}`} maxWidth="max-w-md">
        <form onSubmit={handleSaveAssignment} className="space-y-4 text-sm">
          <div className="p-3 rounded-xl bg-[var(--rm-surface-alt)] text-xs text-[var(--rm-text)]">
            Route load: <b>{assignTarget?.assigned_weight_kg || 0} kg</b> · Orders: <b>{assignTarget?.stop_count || 0}</b> · Depot: <b>{assignTarget?.warehouse_name}</b>
          </div>
          <div>
            <label className="rm-label">Vehicle</label>
            <select
              required
              value={assignForm.vehicle_id}
              onChange={(e) => {
                const vid = e.target.value
                const vObj = whVehicles.find((x) => x.id === vid)
                setAssignForm((f) => ({
                  ...f,
                  vehicle_id: vid,
                  driver_id: vObj?.driver_id || f.driver_id,
                  sync_driver_vehicle: false,
                }))
              }}
              className="rm-input"
            >
              <option value="">Select vehicle...</option>
              {whVehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.vehicle_code} — {v.max_weight_kg} kg ({v.driver_name && v.driver_name !== 'Unassigned' ? `Driver: ${v.driver_name}` : 'No driver'})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="rm-label">Approved Driver</label>
            <select
              value={assignForm.driver_id}
              onChange={(e) => setAssignForm((f) => ({ ...f, driver_id: e.target.value, sync_driver_vehicle: false }))}
              className="rm-input"
            >
              <option value="">Unassigned</option>
              {eligibleDrivers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.driver_code}){d.vehicle_code && d.vehicle_code !== 'Unassigned' ? ` — linked to ${d.vehicle_code}` : ''}
                </option>
              ))}
            </select>
          </div>
          {needsDriverSync && (
            <label className="flex items-start gap-2 text-xs text-[var(--rm-warning-text)] bg-[var(--rm-warning-bg)] p-3 rounded-xl">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={assignForm.sync_driver_vehicle}
                onChange={(e) => setAssignForm((f) => ({ ...f, sync_driver_vehicle: e.target.checked }))}
              />
              <span>
                {selectedDriverObj.name} is currently linked to <b>{selectedDriverObj.vehicle_code}</b>. Check to move {selectedDriverObj.name} onto the selected vehicle (or switch the Vehicle dropdown above to <b>{selectedDriverObj.vehicle_code}</b>).
              </span>
            </label>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setAssignTarget(null)} className="rm-btn-secondary">Cancel</button>
            <button type="submit" disabled={savingAssign} className="rm-btn-primary">
              {savingAssign ? 'Saving...' : 'Save Assignment'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
