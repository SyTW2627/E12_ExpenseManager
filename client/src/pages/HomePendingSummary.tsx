import { useEffect, useState, type ReactNode } from 'react'
import { Icon } from './AuthVisual'
import { useAppDispatch, useAppSelector } from '../store'
import { fetchMyGroups } from '../store/slices/groupsSlice'
import { fetchAllGroupBalances } from '../store/slices/expensesSlice'
import { fetchUserPayments, type Payment } from '../store/slices/paymentsSlice'

interface HomePendingSummaryProps {
  onOpenGroup: (groupId: string) => void
}

interface PendingEntry {
  key: string
  groupId: string
  groupName: string
  counterpartyName: string
  amount: number
  pendingAmount: number
  isOrphanPending?: boolean
}

const round2 = (value: number) => Math.round(value * 100) / 100

const formatMoney = (value: number) =>
  value.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })

const idOf = (ref: Payment['payerId']) => (typeof ref === 'string' ? ref : (ref?._id ?? ''))

const nameOf = (ref: Payment['payerId']) =>
  ref && typeof ref !== 'string' && ref.name ? ref.name : 'Miembro'

interface PendingSectionProps {
  titleId: string
  title: string
  subtitle: string
  tone: 'debt' | 'credit'
  entries: PendingEntry[]
  total: number
  isLoading: boolean
  loadingText: string
  blockingError: string | null
  paymentsWarning: string | null
  emptyText: string
  onOpenGroup: (groupId: string) => void
  renderPerson: (entry: PendingEntry) => ReactNode
  renderTag: (entry: PendingEntry) => string | null
}

function PendingSection({
  titleId,
  title,
  subtitle,
  tone,
  entries,
  total,
  isLoading,
  loadingText,
  blockingError,
  paymentsWarning,
  emptyText,
  onOpenGroup,
  renderPerson,
  renderTag,
}: PendingSectionProps) {
  return (
    <section className="home-pending" aria-labelledby={titleId}>
      <header className="home-pending__header">
        <div>
          <h2 id={titleId}>{title}</h2>
          <p>{subtitle}</p>
        </div>
        {!isLoading && !blockingError && entries.length > 0 && (
          <strong className={`home-pending__total home-pending__total--${tone}`}>
            {formatMoney(total)}
          </strong>
        )}
      </header>

      {isLoading ? (
        <p className="home-pending__message" role="status">{loadingText}</p>
      ) : blockingError ? (
        <p className="home-pending__message home-pending__message--error" role="alert">{blockingError}</p>
      ) : entries.length === 0 ? (
        <p className="home-pending__empty">
          <Icon name="check" size={16} /> {emptyText}
        </p>
      ) : (
        <ul className="home-pending__list">
          {entries.map((entry) => {
            const tag = renderTag(entry)
            return (
              <li key={entry.key}>
                <button
                  type="button"
                  className="home-pending__item"
                  onClick={() => onOpenGroup(entry.groupId)}
                >
                  <span className="home-pending__info">
                    <span className="home-pending__person">{renderPerson(entry)}</span>
                    <span className="home-pending__meta">
                      <span className="home-pending__group">{entry.groupName}</span>
                      {tag && <span className="home-pending__tag">{tag}</span>}
                    </span>
                  </span>
                  <span className="home-pending__right">
                    <span className={`home-pending__amount home-pending__amount--${tone}`}>
                      {formatMoney(entry.amount)}
                    </span>
                    <span className="home-pending__arrow" aria-hidden="true">
                      <Icon name="arrow" size={14} />
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {!blockingError && paymentsWarning && (
        <p className="home-pending__note" role="alert">
          No se pudo comprobar el estado de confirmación de los pagos.
        </p>
      )}
    </section>
  )
}

export default function HomePendingSummary({ onOpenGroup }: HomePendingSummaryProps) {
  const dispatch = useAppDispatch()
  const { user, token } = useAppSelector((state) => state.auth)
  const currentUserId = user?.id ?? user?._id ?? ''
  const { items: groups, loading: groupsLoading, error: groupsError } = useAppSelector((state) => state.groups)
  const { allBalances, allBalancesLoading, allBalancesError } = useAppSelector((state) => state.expenses)
  const {
    userItems: userPayments,
    userLoading: userPaymentsLoading,
    userError: userPaymentsError,
  } = useAppSelector((state) => state.payments)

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

  const isLoading =
    Boolean(token) && (loadedToken !== token || groupsLoading || allBalancesLoading || userPaymentsLoading)
  const blockingError = groupsError || allBalancesError

  const activePendingPayments = userPayments.filter((payment) => payment.status === 'pending')
  const matchedPaymentIds = new Set<string>()
  const pendingPayments: PendingEntry[] = []
  const pendingCollections: PendingEntry[] = []

  const collectPendingAmount = (groupId: string, payerId: string, receiverId: string) => {
    let totalPending = 0
    for (const payment of activePendingPayments) {
      if (
        payment.groupId === groupId &&
        idOf(payment.payerId) === payerId &&
        idOf(payment.receiverId) === receiverId
      ) {
        matchedPaymentIds.add(payment._id)
        totalPending += payment.amount
      }
    }
    return round2(totalPending)
  }

  for (const group of groups) {
    const transactions = allBalances[group._id]?.transactions ?? []
    for (const transaction of transactions) {
      if (transaction.amount <= 0) continue

      if (transaction.from._id === currentUserId) {
        pendingPayments.push({
          key: `${group._id}-${transaction.to._id}`,
          groupId: group._id,
          groupName: group.name,
          counterpartyName: transaction.to.name || 'Miembro',
          amount: transaction.amount,
          pendingAmount: collectPendingAmount(group._id, currentUserId, transaction.to._id),
        })
      } else if (transaction.to._id === currentUserId) {
        pendingCollections.push({
          key: `${group._id}-${transaction.from._id}`,
          groupId: group._id,
          groupName: group.name,
          counterpartyName: transaction.from.name || 'Miembro',
          amount: transaction.amount,
          pendingAmount: collectPendingAmount(group._id, transaction.from._id, currentUserId),
        })
      }
    }
  }

  for (const payment of activePendingPayments) {
    if (matchedPaymentIds.has(payment._id)) continue
    const groupName = groups.find((group) => group._id === payment.groupId)?.name ?? 'Grupo'
    const payerId = idOf(payment.payerId)
    const receiverId = idOf(payment.receiverId)

    if (payerId === currentUserId) {
      pendingPayments.push({
        key: `pending-${payment._id}`,
        groupId: payment.groupId,
        groupName,
        counterpartyName: nameOf(payment.receiverId),
        amount: payment.amount,
        pendingAmount: payment.amount,
        isOrphanPending: true,
      })
    } else if (receiverId === currentUserId) {
      pendingCollections.push({
        key: `pending-${payment._id}`,
        groupId: payment.groupId,
        groupName,
        counterpartyName: nameOf(payment.payerId),
        amount: payment.amount,
        pendingAmount: payment.amount,
        isOrphanPending: true,
      })
    }
  }

  pendingPayments.sort(
    (a, b) => b.amount - a.amount || a.groupName.localeCompare(b.groupName, 'es')
  )
  pendingCollections.sort(
    (a, b) =>
      Number(b.pendingAmount > 0) - Number(a.pendingAmount > 0) ||
      b.amount - a.amount ||
      a.groupName.localeCompare(b.groupName, 'es')
  )

  const totalToPay = round2(pendingPayments.reduce((sum, item) => sum + item.amount, 0))
  const totalToCollect = round2(pendingCollections.reduce((sum, item) => sum + item.amount, 0))

  return (
    <>
      <PendingSection
        titleId="home-pending-payments-title"
        title="Pagos pendientes"
        subtitle="Lo que debes pagar en tus grupos."
        tone="debt"
        entries={pendingPayments}
        total={totalToPay}
        isLoading={isLoading}
        loadingText="Cargando pagos pendientes..."
        blockingError={blockingError}
        paymentsWarning={userPaymentsError}
        emptyText="No tienes pagos pendientes."
        onOpenGroup={onOpenGroup}
        renderPerson={(entry) =>
          entry.isOrphanPending ? (
            <>Pago a <strong>{entry.counterpartyName}</strong></>
          ) : (
            <>Debes a <strong>{entry.counterpartyName}</strong></>
          )
        }
        renderTag={(entry) => {
          if (entry.pendingAmount <= 0) return null
          return entry.isOrphanPending || entry.pendingAmount >= entry.amount
            ? 'Por confirmar'
            : `Por confirmar: ${formatMoney(entry.pendingAmount)}`
        }}
      />

      <PendingSection
        titleId="home-pending-collections-title"
        title="Cobros pendientes"
        subtitle="Lo que otros miembros te deben en tus grupos."
        tone="credit"
        entries={pendingCollections}
        total={totalToCollect}
        isLoading={isLoading}
        loadingText="Cargando cobros pendientes..."
        blockingError={blockingError}
        paymentsWarning={userPaymentsError}
        emptyText="No tienes cobros pendientes."
        onOpenGroup={onOpenGroup}
        renderPerson={(entry) =>
          entry.isOrphanPending ? (
            <>Pago de <strong>{entry.counterpartyName}</strong></>
          ) : (
            <><strong>{entry.counterpartyName}</strong> te debe</>
          )
        }
        renderTag={(entry) => {
          if (entry.pendingAmount <= 0) return null
          return entry.isOrphanPending || entry.pendingAmount >= entry.amount
            ? 'Pendiente de confirmar'
            : `Por confirmar: ${formatMoney(entry.pendingAmount)}`
        }}
      />
    </>
  )
}
