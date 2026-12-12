import { useEffect, useState, type FormEvent } from 'react'
import { Icon } from './AuthVisual'
import { useAppDispatch, useAppSelector } from '../store'
import {
  deleteExpense,
  fetchGroupBalances,
  fetchGroupExpenses,
  updateExpense,
  type Expense,
  type UpdateExpensePayload,
} from '../store/slices/expensesSlice'
import { fetchGroupPayments } from '../store/slices/paymentsSlice'
import GroupBalances from './GroupBalances'
import GroupPayments from './GroupPayments'
import DeleteButton from './DeleteButton'
import { deleteGroup, updateGroup, type Group, type GroupMember } from '../store/slices/groupsSlice'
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

const equalShare = (count: number) => Math.round((100 / count) * 100) / 100

interface ExpenseEditorProps {
  expense: Expense
  members: GroupMember[]
  currentUserId: string
  onCancel: () => void
  onSave: (updates: UpdateExpensePayload) => Promise<string | null>
}

function ExpenseEditor({ expense, members, currentUserId, onCancel, onSave }: ExpenseEditorProps) {
  const isSpecialMode = expense.splitMode === 'roulette' || expense.splitMode === 'allOrNothing'
  const initialSelected = expense.participants.map((p) => (typeof p.userId === 'string' ? p.userId : p.userId._id))
  const initialPercentages: Record<string, string> = {}
  for (const participant of expense.participants) {
    const id = typeof participant.userId === 'string' ? participant.userId : participant.userId._id
    initialPercentages[id] = String(participant.share)
  }

  const [concept, setConcept] = useState(expense.concept)
  const [amount, setAmount] = useState(String(expense.amount))
  const [splitMode, setSplitMode] = useState<'equal' | 'percentage'>(
    expense.splitMode === 'percentage' ? 'percentage' : 'equal'
  )
  const [selected, setSelected] = useState<string[]>(initialSelected)
  const [percentages, setPercentages] = useState<Record<string, string>>(initialPercentages)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const amountValue = Number(amount.replace(',', '.'))
  const percentageTotal = selected.reduce((acc, id) => acc + (Number(percentages[id]) || 0), 0)

  const toggleParticipant = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))
    if (error) setError('')
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmedConcept = concept.trim()
    if (!trimmedConcept) return setError('Escribe un concepto para el gasto.')
    if (!Number.isFinite(amountValue) || amountValue <= 0) return setError('El importe debe ser mayor que 0.')

    const roundedAmount = Math.round(amountValue * 100) / 100
    let payload: UpdateExpensePayload = { concept: trimmedConcept, amount: roundedAmount }

    if (!isSpecialMode) {
      if (selected.length === 0) return setError('Selecciona al menos un participante.')
      if (splitMode === 'percentage' && Math.abs(percentageTotal - 100) > 0.1) {
        return setError(`Los porcentajes deben sumar 100% (ahora suman ${percentageTotal}%).`)
      }
      const equal = equalShare(selected.length)
      payload = {
        ...payload,
        splitMode,
        participants: selected.map((userId) => ({
          userId,
          share: splitMode === 'equal' ? equal : Number(percentages[userId]) || 0,
        })),
      }
    }

    setSaving(true)
    setError('')
    const saveError = await onSave(payload)
    if (saveError) {
      setError(saveError)
      setSaving(false)
    }
  }

  return (
    <form className="expense-editor" onSubmit={handleSubmit} noValidate>
      <div className="expense-editor__row">
        <div className="expense-editor__field">
          <label htmlFor={`edit-expense-concept-${expense._id}`}>Concepto</label>
          <input
            id={`edit-expense-concept-${expense._id}`}
            type="text"
            maxLength={100}
            value={concept}
            onChange={(e) => { setConcept(e.target.value); if (error) setError('') }}
            disabled={saving}
          />
        </div>
        <div className="expense-editor__field expense-editor__field--amount">
          <label htmlFor={`edit-expense-amount-${expense._id}`}>Importe (€)</label>
          <input
            id={`edit-expense-amount-${expense._id}`}
            type="text"
            inputMode="decimal"
            value={amount}
            onChange={(e) => { setAmount(e.target.value.replace(/[^\d.,]/g, '')); if (error) setError('') }}
            disabled={saving}
          />
        </div>
      </div>

      {isSpecialMode ? (
        <p className="expense-editor__note">
          En los gastos de {SPLIT_LABELS[expense.splitMode]} solo se pueden editar el concepto y el importe.
        </p>
      ) : (
        <div className="expense-editor__split">
          <div className="expense-editor__modes" role="radiogroup" aria-label="Modo de reparto">
            <label className="expense-editor__mode">
              <input
                type="radio"
                name={`edit-split-${expense._id}`}
                checked={splitMode === 'equal'}
                onChange={() => { setSplitMode('equal'); if (error) setError('') }}
                disabled={saving}
              />
              A partes iguales
            </label>
            <label className="expense-editor__mode">
              <input
                type="radio"
                name={`edit-split-${expense._id}`}
                checked={splitMode === 'percentage'}
                onChange={() => { setSplitMode('percentage'); if (error) setError('') }}
                disabled={saving}
              />
              Por porcentaje
            </label>
            {splitMode === 'percentage' && (
              <span className="expense-editor__total">Total: {Math.round(percentageTotal * 100) / 100}%</span>
            )}
          </div>

          <ul className="expense-editor__participants">
            {members.map((m) => {
              const checked = selected.includes(m._id)
              return (
                <li key={m._id} className="expense-editor__participant">
                  <label>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleParticipant(m._id)}
                      disabled={saving}
                    />
                    {m._id === currentUserId ? `${m.name} (tú)` : m.name}
                  </label>
                  {checked && splitMode === 'percentage' && (
                    <div className="expense-editor__percent">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.01"
                        inputMode="decimal"
                        aria-label={`Porcentaje de ${m.name}`}
                        value={percentages[m._id] ?? ''}
                        onChange={(e) => {
                          setPercentages((prev) => ({ ...prev, [m._id]: e.target.value }))
                          if (error) setError('')
                        }}
                        disabled={saving}
                      />
                      <span aria-hidden="true">%</span>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {error && <p className="expense-editor__error" role="alert">{error}</p>}

      <div className="expense-editor__actions">
        <button type="submit" className="group-editor__save" disabled={saving}>
          {saving ? 'Guardando...' : 'Guardar gasto'}
        </button>
        <button type="button" className="group-editor__cancel" onClick={onCancel} disabled={saving}>
          Cancelar
        </button>
      </div>
    </form>
  )
}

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

  const [editingGroup, setEditingGroup] = useState(false)
  const [editGroupName, setEditGroupName] = useState(group.name)
  const [editGroupDescription, setEditGroupDescription] = useState(group.description ?? '')
  const [savingGroup, setSavingGroup] = useState(false)
  const [editGroupError, setEditGroupError] = useState('')
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null)

  const openGroupEditor = () => {
    setEditGroupName(group.name)
    setEditGroupDescription(group.description ?? '')
    setEditGroupError('')
    setEditingGroup(true)
  }

  const closeGroupEditor = () => {
    setEditingGroup(false)
    setEditGroupError('')
  }

  const handleUpdateGroup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!token) return
    const trimmedName = editGroupName.trim()
    if (!trimmedName) return setEditGroupError('El nombre del grupo es obligatorio.')

    setSavingGroup(true)
    setEditGroupError('')
    const result = await dispatch(
      updateGroup({
        token,
        groupId: group._id,
        name: trimmedName,
        description: editGroupDescription.trim(),
      })
    )
    setSavingGroup(false)
    if (updateGroup.rejected.match(result)) {
      return setEditGroupError(result.payload ?? 'No se pudo actualizar el grupo.')
    }
    setEditingGroup(false)
  }

  const handleUpdateExpense = async (expenseId: string, updates: UpdateExpensePayload) => {
    if (!token) return 'Debes iniciar sesión para editar gastos.'
    const result = await dispatch(updateExpense({ token, expenseId, updates }))
    if (updateExpense.rejected.match(result)) {
      return result.payload ?? 'No se pudo actualizar el gasto.'
    }
    setEditingExpenseId(null)
    void dispatch(fetchGroupBalances({ token, groupId: group._id }))
    return null
  }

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
            <>
              <button
                type="button"
                className="group-dashboard__edit"
                onClick={editingGroup ? closeGroupEditor : openGroupEditor}
                aria-expanded={editingGroup}
                aria-label={editingGroup ? 'Cerrar edición del grupo' : 'Editar grupo'}
              >
                <Icon name={editingGroup ? 'close' : 'pencil'} size={16} />
                {editingGroup ? 'Cerrar' : 'Editar grupo'}
              </button>
              <DeleteButton
                label="Eliminar grupo"
                question={`¿Eliminar "${group.name}"? Todos los miembros perderán el acceso al grupo y a sus gastos.`}
                disabledReason={hasDebts ? 'Salda todas las cuentas antes de eliminar el grupo' : undefined}
                onDelete={handleDeleteGroup}
              />
            </>
          )}
        </header>

        {editingGroup && isCreator && (
          <form className="group-editor" onSubmit={handleUpdateGroup} noValidate>
            <div className="group-editor__row">
              <div className="group-editor__field">
                <label htmlFor="edit-group-name">Nombre del grupo</label>
                <input
                  id="edit-group-name"
                  type="text"
                  maxLength={100}
                  value={editGroupName}
                  onChange={(e) => { setEditGroupName(e.target.value); if (editGroupError) setEditGroupError('') }}
                  disabled={savingGroup}
                />
              </div>
              <div className="group-editor__field">
                <label htmlFor="edit-group-description">Descripción</label>
                <input
                  id="edit-group-description"
                  type="text"
                  maxLength={250}
                  placeholder="Sin descripción"
                  value={editGroupDescription}
                  onChange={(e) => { setEditGroupDescription(e.target.value); if (editGroupError) setEditGroupError('') }}
                  disabled={savingGroup}
                />
              </div>
            </div>

            {editGroupError && <p className="group-editor__error" role="alert">{editGroupError}</p>}

            <div className="group-editor__actions">
              <button type="submit" className="group-editor__save" disabled={savingGroup}>
                {savingGroup ? 'Guardando...' : 'Guardar cambios'}
              </button>
              <button type="button" className="group-editor__cancel" onClick={closeGroupEditor} disabled={savingGroup}>
                Cancelar
              </button>
            </div>
          </form>
        )}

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
                {(memberId(expense.payerId) === currentUserId || isCreator) && (
                  <div className="group-expense__actions">
                    <button
                      type="button"
                      className="group-expense__edit"
                      aria-label={`Editar gasto ${expense.concept}`}
                      aria-expanded={editingExpenseId === expense._id}
                      onClick={() => setEditingExpenseId((current) => (current === expense._id ? null : expense._id))}
                    >
                      <Icon name={editingExpenseId === expense._id ? 'close' : 'pencil'} size={16} />
                    </button>
                    <DeleteButton
                      compact
                      label={`Eliminar gasto ${expense.concept}`}
                      question={`¿Eliminar "${expense.concept}"? Se recalcularán los saldos del grupo.`}
                      onDelete={() => handleDeleteExpense(expense._id)}
                    />
                  </div>
                )}
                {editingExpenseId === expense._id && (
                  <ExpenseEditor
                    key={expense._id}
                    expense={expense}
                    members={members}
                    currentUserId={currentUserId}
                    onCancel={() => setEditingExpenseId(null)}
                    onSave={(updates) => handleUpdateExpense(expense._id, updates)}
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
