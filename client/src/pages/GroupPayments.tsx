import { useState } from 'react'
import { useAppDispatch, useAppSelector } from '../store'
import { cancelPayment, confirmPayment, type Payment } from '../store/slices/paymentsSlice'
import './GroupPayments.css'

interface GroupPaymentsProps {
  payments: Payment[]
  error: string | null
  currentUserId: string
  formatMoney: (value: number) => string
  formatDate: (value: string) => string
}

const idOf = (user: Payment['payerId']) => (typeof user === 'string' ? user : user?._id)
const nameOf = (user: Payment['payerId']) => (user && typeof user !== 'string' ? user.name : 'una cuenta eliminada')

function PendingPayment({ payment, isPayer, formatMoney, formatDate }: {
  payment: Payment
  isPayer: boolean
  formatMoney: (value: number) => string
  formatDate: (value: string) => string
}) {
  const dispatch = useAppDispatch()
  const token = useAppSelector((state) => state.auth.token)
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const run = async (action: typeof confirmPayment | typeof cancelPayment) => {
    setSaving(true)
    setError('')
    const result = await dispatch(action({ token: token ?? '', id: payment._id }))
    setSaving(false)
    if (action.rejected.match(result)) setError(result.error.message ?? 'No se pudo actualizar el pago.')
  }

  return (
    <li className="group-transfer is-me">
      <span className="group-transfer__text">
        {isPayer
          ? <>Pagaste a <strong>{nameOf(payment.receiverId)}</strong></>
          : <><strong>{nameOf(payment.payerId)}</strong> dice que te ha pagado</>}
        {' '}· {formatDate(payment.createdAt)}
      </span>
      <span className="group-transfer__amount">{formatMoney(payment.amount)}</span>
      {isPayer ? (
        <button type="button" className="payment-button" onClick={() => run(cancelPayment)} disabled={saving}>
          {saving ? 'Cancelando...' : 'Cancelar pago'}
        </button>
      ) : confirming ? (
        <div className="payment-form" role="group" aria-label="Confirmar pago">
          <p>¿Has recibido {formatMoney(payment.amount)}? No se puede deshacer.</p>
          <button type="button" className="payment-button payment-button--solid" onClick={() => run(confirmPayment)} disabled={saving}>
            {saving ? 'Confirmando...' : 'Sí, lo he recibido'}
          </button>
          <button type="button" className="payment-button" onClick={() => { setConfirming(false); setError('') }} disabled={saving} autoFocus>
            Todavía no
          </button>
        </div>
      ) : (
        <button type="button" className="payment-button payment-button--solid" onClick={() => setConfirming(true)}>
          Confirmar
        </button>
      )}
      {error && <p className="payment-error" role="alert">{error}</p>}
    </li>
  )
}

export default function GroupPayments({ payments, error, currentUserId, formatMoney, formatDate }: GroupPaymentsProps) {
  if (payments.length === 0 && !error) return null

  const sorted = [...payments].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const pending = sorted.filter((p) => p.status === 'pending')
  const completed = sorted.filter((p) => p.status === 'completed')

  return (
    <section className="group-balances" aria-labelledby="group-payments-title">
      <header className="group-balances__header">
        <div>
          <h2 id="group-payments-title">Mis pagos</h2>
          <p>Un pago cuenta en los saldos cuando lo confirma quien lo recibe.</p>
        </div>
      </header>

      {error && <p className="group-balances__error" role="alert">{error}</p>}

      {pending.length > 0 && (
        <>
          <h3 className="group-balances__subtitle">Pendientes de confirmar</h3>
          <ul className="group-balances__list">
            {pending.map((payment) => (
              <PendingPayment
                key={payment._id}
                payment={payment}
                isPayer={idOf(payment.payerId) === currentUserId}
                formatMoney={formatMoney}
                formatDate={formatDate}
              />
            ))}
          </ul>
        </>
      )}

      {completed.length > 0 && (
        <details className="payment-history">
          <summary>Historial ({completed.length} {completed.length === 1 ? 'pago confirmado' : 'pagos confirmados'})</summary>
          <ul className="group-balances__list">
            {completed.map((payment) => (
              <li key={payment._id} className="group-transfer">
                <span className="group-transfer__text">
                  {idOf(payment.payerId) === currentUserId
                    ? <>Pagaste a <strong>{nameOf(payment.receiverId)}</strong></>
                    : <><strong>{nameOf(payment.payerId)}</strong> te pagó</>}
                  {' '}· {formatDate(payment.createdAt)}
                </span>
                <span className="group-transfer__amount">{formatMoney(payment.amount)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
