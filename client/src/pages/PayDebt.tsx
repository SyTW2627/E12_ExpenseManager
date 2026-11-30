import { useState, type FormEvent } from 'react'
import { useAppDispatch, useAppSelector } from '../store'
import { createPayment } from '../store/slices/paymentsSlice'

interface PayDebtProps {
  groupId: string
  receiver: { _id: string; name: string }
  remaining: number
  formatMoney: (value: number) => string
}

export default function PayDebt({ groupId, receiver, remaining, formatMoney }: PayDebtProps) {
  const dispatch = useAppDispatch()
  const token = useAppSelector((state) => state.auth.token)
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  if (remaining <= 0) return <span className="payment-tag">Por confirmar</span>

  if (!open) {
    return (
      <button
        type="button"
        className="payment-button payment-button--solid"
        onClick={() => { setAmount(remaining.toFixed(2)); setError(''); setOpen(true) }}
        aria-label={`Pagar a ${receiver.name}`}
      >
        Pagar
      </button>
    )
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const value = Math.round(Number(amount.replace(',', '.')) * 100) / 100
    if (!(value > 0)) return setError('Introduce un importe mayor que 0.')
    if (value > remaining) return setError(`Como máximo puedes pagar ${formatMoney(remaining)}.`)

    setSaving(true)
    setError('')
    const result = await dispatch(createPayment({ token: token ?? '', groupId, receiverId: receiver._id, amount: value }))
    setSaving(false)
    if (createPayment.rejected.match(result)) return setError(result.error.message ?? 'No se pudo registrar el pago.')
    setOpen(false)
  }

  return (
    <form className="payment-form" onSubmit={handleSubmit} noValidate>
      <label>
        Importe pagado a {receiver.name} (€)
        <input
          type="text"
          inputMode="decimal"
          value={amount}
          onChange={(event) => { setAmount(event.target.value); setError('') }}
          disabled={saving}
          autoFocus
        />
      </label>
      <button type="submit" className="payment-button payment-button--solid" disabled={saving}>
        {saving ? 'Registrando...' : 'Registrar pago'}
      </button>
      <button type="button" className="payment-button" onClick={() => setOpen(false)} disabled={saving}>
        Cerrar
      </button>
      {error && <p className="payment-error" role="alert">{error}</p>}
    </form>
  )
}
