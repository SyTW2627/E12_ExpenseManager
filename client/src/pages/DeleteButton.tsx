import { useState } from 'react'
import { Icon } from './AuthVisual'
import './DeleteButton.css'

interface DeleteButtonProps {
  label: string
  question: string
  compact?: boolean
  disabledReason?: string | undefined
  onDelete: () => Promise<string | null>
}

export default function DeleteButton({ label, question, compact = false, disabledReason, onDelete }: DeleteButtonProps) {
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleDelete = async () => {
    setDeleting(true)
    setError(null)
    setError(await onDelete())
    setDeleting(false)
  }

  if (!confirming) {
    return (
      <button
        type="button"
        className={`delete-button${compact ? ' delete-button--compact' : ''}`}
        onClick={() => setConfirming(true)}
        aria-label={label}
        title={disabledReason ?? label}
        disabled={Boolean(disabledReason)}
      >
        <Icon name="trash" size={16} /> {!compact && label}
      </button>
    )
  }

  return (
    <div className="delete-confirm" role="group" aria-label={label}>
      <p>{question}</p>
      <button type="button" className="delete-button delete-button--solid" onClick={handleDelete} disabled={deleting}>
        {deleting ? 'Eliminando...' : 'Sí, eliminar'}
      </button>
      <button
        type="button"
        className="delete-button delete-button--cancel"
        onClick={() => { setConfirming(false); setError(null) }}
        disabled={deleting}
        autoFocus
      >
        Cancelar
      </button>
      {error && <p className="delete-confirm__error" role="alert">{error}</p>}
    </div>
  )
}
