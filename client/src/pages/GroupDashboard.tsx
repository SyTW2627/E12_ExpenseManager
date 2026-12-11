import { useEffect } from 'react'
import { Icon } from './AuthVisual'
import { useAppDispatch, useAppSelector } from '../store'
import { deleteExpense, fetchGroupBalances, fetchGroupExpenses, type Expense } from '../store/slices/expensesSlice'
import { fetchGroupPayments } from '../store/slices/paymentsSlice'
import GroupBalances from './GroupBalances'
import GroupPayments from './GroupPayments'
import DeleteButton from './DeleteButton'
import { deleteGroup, type Group, type GroupMember } from '../store/slices/groupsSlice'
import GroupExpensesChart, { type MemberPaid } from './GroupExpensesChart'
import './GroupDashboard.css'

const formatMoney = (value: number) =>
  value.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })

const formatDate = (value: string) =>
  new Date(value).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })

const SPLIT_LABELS: Record<Expense['splitMode'], string> = {
  equal: 'A partes iguales',
  percentage: 'Por porcentaje',
  roulette: 'Ruleta',
  allOrNothing: 'Todo o nada',
}

const trustTone = (score: number) => (score >= 70 ? 'high' : score >= 40 ? 'mid' : 'low')

interface GroupDashboardProps {
  group: Group
  onBack: () => void
}

export default function GroupDashboard({ group, onBack }: GroupDashboardProps) {
  const dispatch = useAppDispatch()
  const token = useAppSelector((state) => state.auth.token)
  const currentUser = useAppSelector((state) => state.auth.user)
  const currentUserId = currentUser?.id ?? currentUser?._id ?? ''
  const { items, listGroupId, loading, error, balances, balancesLoading, balancesError } = useAppSelector(
    (state) => state.expenses
  )

  useEffect(() => {
    if (token) void dispatch(fetchGroupExpenses({ token, groupId: group._id }))
  }, [dispatch, token, group._id])

  useEffect(() => {
    if (token) void dispatch(fetchGroupPayments({ token, groupId: group._id }))
  }, [dispatch, token, group._id])

  const paymentsState = useAppSelector((state) => state.payments)
  const payments = paymentsState.groupId === group._id ? paymentsState.items : []
  const paymentsReady = paymentsState.groupId === group._id && !paymentsState.loading && !paymentsState.error
  const confirmedCount = payments.filter((p) => p.status === 'completed').length

  const expenses = listGroupId === group._id ? items : []
  const expensesCount = expenses.length

  useEffect(() => {
    if (token) void dispatch(fetchGroupBalances({ token, groupId: group._id }))
  }, [dispatch, token, group._id, expensesCount, confirmedCount])

  const groupBalances = balances?.groupId === group._id ? balances : null
  const members = group.members.filter((m): m is GroupMember => typeof m !== 'string')
  const total = expenses.reduce((acc, expense) => acc + expense.amount, 0)

  const memberId = (user: GroupMember | string) => (typeof user === 'string' ? user : user._id)
  const isCreator = memberId(group.createdBy) === currentUserId
  const hasDebts = groupBalances?.balances.some((b) => b.balance !== 0)

  const handleDeleteExpense = async (expenseId: string) => {
    const result = await dispatch(deleteExpense({ token: token ?? '', expenseId }))
    return deleteExpense.rejected.match(result) ? result.payload ?? 'No se pudo eliminar el gasto.' : null
  }

  const handleDeleteGroup = async () => {
    const result = await dispatch(deleteGroup({ token: token ?? '', groupId: group._id }))
    if (deleteGroup.rejected.match(result)) return result.payload ?? 'No se pudo eliminar el grupo.'
    onBack()
    return null
  }

  const userName = (user: GroupMember | string) => {
    const id = typeof user === 'string' ? user : user._id
    if (id === currentUserId) return 'Tú'
    if (typeof user !== 'string') return user.name
    return members.find((m) => m._id === id)?.name ?? 'Miembro'
  }

  const paidByMember = new Map<string, MemberPaid>()
  for (const member of members) {
    paidByMember.set(member._id, { id: member._id, name: member._id === currentUserId ? `${member.name} (tú)` : member.name, paid: 0 })
  }
  for (const expense of expenses) {
    const payerId = typeof expense.payerId === 'string' ? expense.payerId : expense.payerId._id
    const entry = paidByMember.get(payerId) ?? { id: payerId, name: userName(expense.payerId), paid: 0 }
    entry.paid = Math.round((entry.paid + expense.amount) * 100) / 100
    paidByMember.set(payerId, entry)
  }
  const chartData = [...paidByMember.values()].sort((a, b) => b.paid - a.paid || a.name.localeCompare(b.name))

  return (
    <section className="dashboard-content" aria-labelledby="group-dashboard-title">
      <div className="group-dashboard">
        <button type="button" className="group-dashboard__back" onClick={onBack}>
          <Icon name="arrow" size={16} /> Mis grupos
        </button>

        <header className="group-dashboard__header">
          <span className="group-dashboard__icon" aria-hidden="true"><Icon name="users" size={24} /></span>
          <div className="group-dashboard__heading">
            <h1 id="group-dashboard-title">{group.name}</h1>
            <p>{group.description || 'Sin descripción'}</p>
          </div>
          {group.inviteCode && (
            <span className="group-dashboard__code" title="Código de invitación">{group.inviteCode}</span>
          )}
          {isCreator && (
            <DeleteButton
              label="Eliminar grupo"
              question={`¿Eliminar "${group.name}"? Todos los miembros perderán el acceso al grupo y a sus gastos.`}
              disabledReason={hasDebts ? 'Salda todas las cuentas antes de eliminar el grupo' : undefined}
              onDelete={handleDeleteGroup}
            />
          )}
        </header>

        <dl className="group-dashboard__stats">
          <div>
            <dt>Total gastado</dt>
            <dd>{formatMoney(total)}</dd>
          </div>
          <div>
            <dt>Gastos</dt>
            <dd>{expenses.length}</dd>
          </div>
          <div>
            <dt>Miembros</dt>
            <dd>{group.members.length}</dd>
          </div>
        </dl>

        <section className="group-balances" aria-labelledby="group-members-title">
          <header className="group-balances__header">
            <div>
              <h2 id="group-members-title">Miembros</h2>
              <p>La confianza (0-100) es global: se calcula con todos los pagos y grupos de cada usuario.</p>
            </div>
          </header>
          <ul className="group-balances__list">
            {[...members]
              .sort((a, b) => (b.trustScore ?? 0) - (a.trustScore ?? 0) || a.name.localeCompare(b.name))
              .map((member) => {
                const score = member.trustScore ?? 0
                return (
                  <li key={member._id} className={`group-balance${member._id === currentUserId ? ' is-me' : ''}`}>
                    <span className="group-balance__name">
                      {member._id === currentUserId ? `${member.name} (tú)` : member.name}
                    </span>
                    {memberId(group.createdBy) === member._id && (
                      <span className="group-balance__status">Creador</span>
                    )}
                    <span
                      className={`group-member__trust group-member__trust--${trustTone(score)}`}
                      title="Puntuación de confianza"
                    >
                      {score}
                    </span>
                  </li>
                )
              })}
          </ul>
        </section>

        {(expenses.length > 0 || groupBalances?.balances.some((b) => b.balance !== 0)) && (
          <GroupBalances
            data={groupBalances}
            loading={balancesLoading}
            error={balancesError}
            currentUserId={currentUserId}
            payments={paymentsReady ? payments : null}
            formatMoney={formatMoney}
          />
        )}

        <GroupPayments
          payments={payments}
          error={paymentsState.error}
          currentUserId={currentUserId}
          formatMoney={formatMoney}
          formatDate={formatDate}
        />

        {expenses.length > 0 && <GroupExpensesChart data={chartData} formatMoney={formatMoney} />}

        <h2 className="group-dashboard__subtitle">Gastos del grupo</h2>

        {loading && expenses.length === 0 ? (
          <p className="group-dashboard__message" role="status">Cargando gastos...</p>
        ) : error ? (
          <p className="group-dashboard__message group-dashboard__message--error" role="alert">{error}</p>
        ) : expenses.length === 0 ? (
          <div className="group-dashboard__empty">
            <span className="group-dashboard__empty-icon" aria-hidden="true"><Icon name="receipt" size={26} /></span>
            <h3>Todavía no hay gastos</h3>
            <p>Los gastos que se registren en este grupo aparecerán aquí.</p>
          </div>
        ) : (
          <ul className="group-expenses">
            {expenses.map((expense) => (
              <li key={expense._id} className="group-expense">
                <span className="group-expense__icon" aria-hidden="true"><Icon name="receipt" size={18} /></span>
                <div className="group-expense__info">
                  <p className="group-expense__concept">{expense.concept}</p>
                  <p className="group-expense__meta">
                    Pagado por <strong>{userName(expense.payerId)}</strong> · {formatDate(expense.createdAt)}
                  </p>
                  <p className="group-expense__split">
                    {SPLIT_LABELS[expense.splitMode] ?? expense.splitMode} · {expense.participants.length}{' '}
                    {expense.participants.length === 1 ? 'participante' : 'participantes'}
                  </p>
                </div>
                <span className="group-expense__amount">{formatMoney(expense.amount)}</span>
                {memberId(expense.payerId) === currentUserId && (
                  <DeleteButton
                    compact
                    label={`Eliminar gasto ${expense.concept}`}
                    question={`¿Eliminar "${expense.concept}"? Se recalcularán los saldos del grupo.`}
                    onDelete={() => handleDeleteExpense(expense._id)}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
