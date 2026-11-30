import { useEffect, useState } from 'react'
import { Icon } from './AuthVisual'
import { useAppDispatch, useAppSelector } from '../store'
import { fetchMyGroups } from '../store/slices/groupsSlice'
import { fetchAllGroupBalances } from '../store/slices/expensesSlice'
import { fetchUserPayments, type Payment } from '../store/slices/paymentsSlice'

interface StatCard {
  icon: 'user' | 'mail' | 'lock' | 'eye' | 'eye-off' | 'arrow' | 'check' | 'users' | 'sparkles' | 'chart' | 'receipt' | 'bell' | 'camera' | 'trash' | 'pencil' | 'close'
  label: string
  value: string
  subtext?: string
  color: 'purple' | 'green' | 'blue' | 'orange'
}

const formatMoney = (value: number) =>
  value.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })

const round2 = (value: number) => Math.round(value * 100) / 100

interface StatsData {
  trueScore: number
  totalPaid: number
  totalPayments: number
  completedPayments: number
  pendingPayments: number
  completedRate: number
  groupsCount: number
  totalBalance: number
}

const MONTHS_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

const idOf = (ref: Payment['payerId']) => (typeof ref === 'string' ? ref : (ref?._id ?? ''))

interface StatsChartsProps {
  payments: Payment[]
  groups: { _id: string; name: string }[]
  userId: string
}

function StatsCharts({ payments, groups, userId }: StatsChartsProps) {
  if (payments.length === 0) {
    return <p className="home-charts-empty">Aún no tienes pagos para mostrar en gráficas.</p>
  }

  const completed = payments.filter((p) => p.status === 'completed').length
  const pending = payments.length - completed
  const completedPercent = Math.round((completed / payments.length) * 100)
  // Pagos que has hecho tú (eres el pagador)
  const paid = payments.filter((p) => idOf(p.payerId) === userId)

  // Últimos 6 meses
  const now = new Date()
  const months = Array.from({ length: 6 }, (_, i) => {
    const date = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1)
    return { year: date.getFullYear(), month: date.getMonth(), label: MONTHS_ES[date.getMonth()], total: 0 }
  })
  for (const payment of paid) {
    const date = new Date(payment.createdAt)
    const bucket = months.find((m) => m.year === date.getFullYear() && m.month === date.getMonth())
    if (bucket) bucket.total += payment.amount
  }
  const maxMonth = Math.max(...months.map((m) => m.total), 1)

  // Importe pagado por grupo (top 5)
  const byGroup = new Map<string, number>()
  for (const payment of paid) {
    byGroup.set(payment.groupId, (byGroup.get(payment.groupId) ?? 0) + payment.amount)
  }
  const groupRows = [...byGroup.entries()]
    .map(([groupId, total]) => ({
      groupId,
      name: groups.find((g) => g._id === groupId)?.name ?? 'Grupo',
      total,
    }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 5)
  const maxGroup = Math.max(...groupRows.map((g) => g.total), 1)

  const radius = 42
  const circumference = 2 * Math.PI * radius
  const completedLength = (completed / payments.length) * circumference

  return (
    <div className="home-charts">
      <figure className="home-chart">
        <figcaption className="home-chart__title">Estado de tus pagos</figcaption>
        <div className="home-donut">
          <svg
            viewBox="0 0 100 100"
            width="120"
            height="120"
            role="img"
            aria-label={`${completed} completados y ${pending} pendientes`}
          >
            <circle cx="50" cy="50" r={radius} fill="none" stroke="#ffe4cc" strokeWidth="12" />
            <circle
              cx="50"
              cy="50"
              r={radius}
              fill="none"
              stroke="#1e8e5a"
              strokeWidth="12"
              strokeDasharray={`${completedLength} ${circumference}`}
              transform="rotate(-90 50 50)"
            />
            <text x="50" y="55" textAnchor="middle" fontSize="18" fontWeight="800" fill="#1a2340">
              {completedPercent}%
            </text>
          </svg>
          <ul className="home-donut__legend">
            <li><span className="home-dot home-dot--green" /> Completados <strong>{completed}</strong></li>
            <li><span className="home-dot home-dot--orange" /> Pendientes <strong>{pending}</strong></li>
          </ul>
        </div>
      </figure>

      <figure className="home-chart">
        <figcaption className="home-chart__title">Pagado por grupo</figcaption>
        {groupRows.length === 0 ? (
          <p className="home-charts-empty">No has realizado pagos todavía.</p>
        ) : (
          <div className="home-hbars">
            {groupRows.map((row) => (
              <div key={row.groupId} className="home-hbar">
                <span className="home-hbar__label" title={row.name}>{row.name}</span>
                <span className="home-hbar__track" aria-hidden="true">
                  <span className="home-hbar__fill" style={{ width: `${(row.total / maxGroup) * 100}%` }} />
                </span>
                <span className="home-hbar__value">{formatMoney(row.total)}</span>
              </div>
            ))}
          </div>
        )}
      </figure>

      <figure className="home-chart home-chart--wide">
        <figcaption className="home-chart__title">Tus pagos en los últimos 6 meses</figcaption>
        <div className="home-bars" role="img" aria-label="Importe pagado por mes en los últimos 6 meses">
          {months.map((m) => (
            <div key={`${m.year}-${m.month}`} className="home-bars__col">
              <span className="home-bars__value">
                {m.total > 0 ? `${Math.round(m.total)} €` : ''}
              </span>
              <span className="home-bars__bar" style={{ height: `${(m.total / maxMonth) * 100}%` }} />
              <span className="home-bars__label">{m.label}</span>
            </div>
          ))}
        </div>
      </figure>
    </div>
  )
}

export default function HomeStats() {
  const dispatch = useAppDispatch()
  const { user, token } = useAppSelector((state) => state.auth)
  const { items: groups, loading: groupsLoading } = useAppSelector((state) => state.groups)
  const { allBalances, allBalancesLoading } = useAppSelector((state) => state.expenses)
  const {
    userItems: userPayments,
    userLoading: userPaymentsLoading,
  } = useAppSelector((state) => state.payments)

  const [statsData, setStatsData] = useState<StatsData>({
    trueScore: 0,
    totalPaid: 0,
    totalPayments: 0,
    completedPayments: 0,
    pendingPayments: 0,
    completedRate: 0,
    groupsCount: 0,
    totalBalance: 0,
  })

  const [loadedToken, setLoadedToken] = useState<string | null>(null)

  useEffect(() => {
    if (!token) return
    let cancelled = false

    const load = async () => {
      const [groupsResult] = await Promise.all([
        dispatch(fetchMyGroups(token)),
        dispatch(fetchUserPayments({ token })),
      ])
      if (!cancelled && fetchMyGroups.fulfilled.match(groupsResult)) {
        await dispatch(
          fetchAllGroupBalances({
            token,
            groupIds: groupsResult.payload.map((group) => group._id),
          })
        )
      }
      if (!cancelled) setLoadedToken(token)
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [dispatch, token])

  useEffect(() => {
    if (loadedToken === token && groups.length > 0) {
      let totalPaid = 0
      let totalBalance = 0
      const userId = user?.id ?? user?._id ?? ''

      for (const group of groups) {
        const transactions = allBalances[group._id]?.transactions ?? []
        for (const transaction of transactions) {
          if (transaction.from._id === userId) {
            totalPaid += Math.max(0, transaction.amount)
          }
          if (transaction.to._id === userId) {
            totalBalance += Math.max(0, transaction.amount)
          } else if (transaction.from._id === userId) {
            totalBalance -= Math.max(0, transaction.amount)
          }
        }
      }

      const completedPayments = userPayments.filter((p) => p.status === 'completed').length
      const pendingPayments = userPayments.filter((p) => p.status === 'pending').length
      const totalPayments = userPayments.length

      const completedRate = totalPayments > 0 ? (completedPayments / totalPayments) * 100 : 100
      const groupBonus = Math.min(groups.length * 5, 15)
      const trueScore = Math.round(Math.min(100, completedRate * 0.85 + groupBonus))

      setStatsData({
        trueScore,
        totalPaid: round2(totalPaid),
        totalPayments,
        completedPayments,
        pendingPayments,
        completedRate: Math.round(completedRate),
        groupsCount: groups.length,
        totalBalance: round2(Math.abs(totalBalance)),
      })
    }
  }, [loadedToken, token, groups, allBalances, userPayments, user])

  const isLoading = Boolean(token) && (loadedToken !== token || groupsLoading || allBalancesLoading || userPaymentsLoading)
  const userId = user?.id ?? user?._id ?? ''

  const stats: StatCard[] = [
    {
      icon: 'sparkles',
      label: 'Trust Score',
      value: `${statsData.trueScore}`,
      subtext: 'Tu puntuación de confianza',
      color: 'purple',
    },
    {
      icon: 'check',
      label: 'Pagos Completados',
      value: `${statsData.completedPayments}/${statsData.totalPayments}`,
      subtext: `${statsData.completedRate}% de tasa de confirmación`,
      color: 'green',
    },
    {
      icon: 'receipt',
      label: 'Total Pagado',
      value: formatMoney(statsData.totalPaid),
      subtext: 'En todos tus grupos',
      color: 'blue',
    },
    {
      icon: 'users',
      label: 'Grupos Activos',
      value: `${statsData.groupsCount}`,
      subtext: `${statsData.groupsCount === 1 ? 'grupo' : 'grupos'}`,
      color: 'orange',
    },
  ]

  return (
    <section className="home-stats-container" aria-labelledby="stats-title">
      <header className="home-stats-header">
        <div>
          <h2 id="stats-title">Tus Estadísticas</h2>
          <p>Tu actividad y confiabilidad en la plataforma</p>
        </div>
      </header>

      {isLoading ? (
        <div className="home-stats-loading">
          <p>Cargando estadísticas...</p>
        </div>
      ) : (
        <div className="home-stats-grid">
          {stats.map((stat) => (
            <div key={stat.label} className={`home-stat-card home-stat-card--${stat.color}`}>
              <div className="home-stat-card__icon" aria-hidden="true">
                <Icon name={stat.icon} size={20} />
              </div>
              <div className="home-stat-card__content">
                <p className="home-stat-card__label">{stat.label}</p>
                <p className="home-stat-card__value">{stat.value}</p>
                {stat.subtext && <p className="home-stat-card__subtext">{stat.subtext}</p>}
              </div>
            </div>
          ))}
        </div>
      )}

      {!isLoading && <StatsCharts payments={userPayments} groups={groups} userId={userId} />}
    </section>
  )
}
