import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Icon } from './AuthVisual'
import { useAppDispatch, useAppSelector } from '../store'
import {
  clearProfileFeedback,
  deleteAccount,
  fetchMe,
  logout,
  updateAvatar,
  updatePassword,
  updateProfile,
} from '../store/slices/authSlice'
import NotificationsPanel from './Notifications'
import HomePendingSummary from './HomePendingSummary'
import HomeStats from './HomeStats'
import './Home.css'

const isValidEmail = (value: string) => {
  if (!value || /\s/.test(value)) return false
  const atIndex = value.indexOf('@')
  if (atIndex <= 0 || atIndex !== value.lastIndexOf('@')) return false
  const domain = value.slice(atIndex + 1)
  const dotIndex = domain.indexOf('.')
  return dotIndex > 0 && domain.lastIndexOf('.') < domain.length - 1
}
// Deben coincidir con las validaciones del backend (userController)
const MIN_PASSWORD_LENGTH = 8
const MAX_AVATAR_BYTES = 2 * 1024 * 1024
const ALLOWED_AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/webp']

function readAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error ?? new Error('No se pudo leer la imagen.'))
    reader.readAsDataURL(file)
  })
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')
}

function ProfilePanel() {
  const dispatch = useAppDispatch()
  const {
    user,
    token,
    profileSaving,
    profileError,
    profileNotice,
    deletingAccount,
    deleteError,
    passwordSaving,
    passwordError,
    passwordNotice,
    avatarSaving,
    avatarError,
  } = useAppSelector((state) => state.auth)
  const userId = user?.id ?? user?._id ?? ''

  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(user?.name ?? '')
  const [email, setEmail] = useState(user?.email ?? '')
  const [localError, setLocalError] = useState('')
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordLocalError, setPasswordLocalError] = useState('')
  const [photoLocalError, setPhotoLocalError] = useState('')

  const avatarInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => () => { dispatch(clearProfileFeedback()) }, [dispatch])

  const resetFeedback = () => {
    if (localError) setLocalError('')
    if (passwordLocalError) setPasswordLocalError('')
    if (photoLocalError) setPhotoLocalError('')
    if (profileError || profileNotice || deleteError || passwordError || passwordNotice || avatarError) {
      dispatch(clearProfileFeedback())
    }
  }

  const openEditor = () => {
    setName(user?.name ?? '')
    setEmail(user?.email ?? '')
    resetFeedback()
    setEditing(true)
  }

  const closeEditor = () => {
    setEditing(false)
    setConfirmingDelete(false)
    resetFeedback()
  }

  const trimmedName = name.trim()
  const trimmedEmail = email.trim().toLowerCase()
  const hasChanges = trimmedName !== (user?.name ?? '') || trimmedEmail !== (user?.email ?? '')

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!token || !userId) return
    if (!trimmedName) return setLocalError('El nombre no puede estar vacío.')
    if (!isValidEmail(trimmedEmail)) return setLocalError('Introduce un correo electrónico válido.')

    const result = await dispatch(updateProfile({ token, userId, name: trimmedName, email: trimmedEmail }))
    if (updateProfile.fulfilled.match(result)) {
      setEditing(false)
      setConfirmingDelete(false)
    }
  }

  const handleDelete = async () => {
    if (!token || !userId) return
    const result = await dispatch(deleteAccount({ token, userId }))
    if (deleteAccount.fulfilled.match(result)) dispatch(logout())
  }

  const clearPasswordFeedback = () => {
    if (passwordLocalError) setPasswordLocalError('')
    if (passwordError || passwordNotice) dispatch(clearProfileFeedback())
  }

  const handlePasswordSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!token || !userId) return
    if (!currentPassword || !newPassword || !confirmPassword) {
      return setPasswordLocalError('Rellena los tres campos de contraseña.')
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      return setPasswordLocalError(`La nueva contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`)
    }
    if (newPassword !== confirmPassword) {
      return setPasswordLocalError('La nueva contraseña no coincide con la repetición.')
    }
    if (newPassword === currentPassword) {
      return setPasswordLocalError('La nueva contraseña debe ser distinta de la actual.')
    }

    setPasswordLocalError('')
    const result = await dispatch(updatePassword({ token, userId, currentPassword, newPassword }))
    if (updatePassword.fulfilled.match(result)) {
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
    }
  }

  const handlePhotoChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = '' // Permite volver a elegir el mismo archivo más tarde
    if (!file || !token || !userId) return

    if (!ALLOWED_AVATAR_TYPES.includes(file.type)) {
      return setPhotoLocalError('Usa una imagen PNG, JPEG o WebP.')
    }
    if (file.size > MAX_AVATAR_BYTES) {
      return setPhotoLocalError('La imagen no puede superar los 2 MB.')
    }

    setPhotoLocalError('')
    try {
      const avatar = await readAsDataUrl(file)
      await dispatch(updateAvatar({ token, userId, avatar }))
    } catch {
      setPhotoLocalError('No se pudo leer la imagen.')
    }
  }

  const handleRemovePhoto = async () => {
    if (!token || !userId) return
    setPhotoLocalError('')
    await dispatch(updateAvatar({ token, userId, avatar: null }))
  }

  const activeError = localError || profileError
  const activePasswordError = passwordLocalError || passwordError
  const activePhotoError = photoLocalError || avatarError

  return (
    <section className="profile-panel" aria-labelledby="profile-title">
      <header className="profile-panel__header">
        <div>
          <h2 id="profile-title">Mi perfil</h2>
          <p>Gestiona tus datos personales y tu cuenta.</p>
        </div>
        <button
          type="button"
          className={`profile-edit-toggle${editing ? ' is-open' : ''}`}
          onClick={editing ? closeEditor : openEditor}
          aria-label={editing ? 'Cerrar edición del perfil' : 'Editar perfil'}
          title={editing ? 'Cerrar' : 'Editar perfil'}
          aria-expanded={editing}
          aria-controls="profile-editor"
        >
          <Icon name={editing ? 'close' : 'pencil'} size={18} />
        </button>
      </header>

      <div className="profile-avatar">
        {user?.avatar ? (
          <img className="profile-avatar__image profile-avatar__image--photo" src={user.avatar} alt={`Foto de ${user.name}`} />
        ) : (
          <span className="profile-avatar__image" aria-hidden="true">{initials(user?.name ?? '') || '?'}</span>
        )}
        <div className="profile-avatar__info">
          <p className="profile-avatar__name">{user?.name}</p>
          <p className="profile-avatar__email">{user?.email}</p>
          {editing && (
            <div className="profile-avatar__actions">
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={handlePhotoChange}
              />
              <button
                type="button"
                className="profile-avatar__button"
                onClick={() => avatarInputRef.current?.click()}
                disabled={avatarSaving}
              >
                <Icon name="camera" size={16} /> {avatarSaving ? 'Guardando...' : 'Cambiar foto'}
              </button>
              {user?.avatar && (
                <button
                  type="button"
                  className="profile-avatar__button profile-avatar__button--remove"
                  onClick={handleRemovePhoto}
                  disabled={avatarSaving}
                >
                  Quitar foto
                </button>
              )}
              {activePhotoError && (
                <p className="profile-feedback profile-feedback--error" role="alert">{activePhotoError}</p>
              )}
            </div>
          )}
        </div>
      </div>

      {!editing && profileNotice && (
        <p className="profile-feedback profile-feedback--success" role="status">{profileNotice}</p>
      )}

      {editing && (
        <div id="profile-editor" className="profile-editor">
          <form className="profile-section" onSubmit={handleSubmit} noValidate>
            <h3>Datos personales</h3>

            <div className="profile-field">
              <label htmlFor="profile-name">Nombre</label>
              <input
                id="profile-name"
                type="text"
                autoComplete="name"
                maxLength={100}
                value={name}
                onChange={(event) => { setName(event.target.value); resetFeedback() }}
                disabled={profileSaving}
              />
            </div>

            <div className="profile-field">
              <label htmlFor="profile-email">Correo electrónico</label>
              <input
                id="profile-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => { setEmail(event.target.value); resetFeedback() }}
                disabled={profileSaving}
              />
            </div>

            {activeError && <p className="profile-feedback profile-feedback--error" role="alert">{activeError}</p>}

            <button className="profile-button" type="submit" disabled={profileSaving || !hasChanges}>
              {profileSaving ? 'Guardando...' : 'Guardar cambios'}
            </button>
          </form>

          <form className="profile-section" onSubmit={handlePasswordSubmit} noValidate>
            <h3>Contraseña</h3>
            <div className="profile-field">
              <label htmlFor="profile-current-password">Contraseña actual</label>
              <input
                id="profile-current-password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(event) => { setCurrentPassword(event.target.value); clearPasswordFeedback() }}
                disabled={passwordSaving}
              />
            </div>
            <div className="profile-field">
              <label htmlFor="profile-new-password">Nueva contraseña</label>
              <input
                id="profile-new-password"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => { setNewPassword(event.target.value); clearPasswordFeedback() }}
                disabled={passwordSaving}
              />
            </div>
            <div className="profile-field">
              <label htmlFor="profile-confirm-password">Repite la nueva contraseña</label>
              <input
                id="profile-confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => { setConfirmPassword(event.target.value); clearPasswordFeedback() }}
                disabled={passwordSaving}
              />
            </div>

            {activePasswordError && (
              <p className="profile-feedback profile-feedback--error" role="alert">{activePasswordError}</p>
            )}
            {passwordNotice && !activePasswordError && (
              <p className="profile-feedback profile-feedback--success" role="status">{passwordNotice}</p>
            )}

            <button className="profile-button" type="submit" disabled={passwordSaving}>
              {passwordSaving ? 'Cambiando...' : 'Cambiar contraseña'}
            </button>
          </form>

          <div className="profile-section profile-danger">
            <h3>Eliminar cuenta</h3>
            <p>Se borrará tu cuenta de forma permanente (solo si no tienes deudas ni pagos pendientes). Esta acción no se puede deshacer.</p>

            {deleteError && <p className="profile-feedback profile-feedback--error" role="alert">{deleteError}</p>}

            {confirmingDelete ? (
              <div className="profile-danger__confirm">
                <p>¿Seguro que quieres eliminar tu cuenta?</p>
                <div className="profile-danger__actions">
                  <button type="button" className="profile-danger__button" onClick={handleDelete} disabled={deletingAccount}>
                    {deletingAccount ? 'Eliminando...' : 'Sí, eliminar mi cuenta'}
                  </button>
                  <button
                    type="button"
                    className="profile-danger__cancel"
                    onClick={() => { setConfirmingDelete(false); resetFeedback() }}
                    disabled={deletingAccount}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" className="profile-danger__button" onClick={() => setConfirmingDelete(true)}>
                <Icon name="trash" size={16} /> Eliminar mi cuenta
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  )
}

function NotificationsMenu({ onOpenGroup }: { onOpenGroup: (groupId: string) => void }) {
  const unreadCount = useAppSelector((state) => state.notifications.items.filter((n) => !n.read).length)
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  const close = () => {
    setOpen(false)
    buttonRef.current?.focus()
  }

  // Se cierra al hacer clic fuera o al pulsar Escape
  useEffect(() => {
    if (!open) return
    const handlePointer = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', handlePointer)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handlePointer)
      document.removeEventListener('keydown', handleKey)
    }
  }, [open])

  return (
    <div className="home-notifications" ref={containerRef}>
      <button
        ref={buttonRef}
        type="button"
        className={`home-notifications__button${open ? ' is-open' : ''}`}
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        aria-controls="home-notifications-panel"
      >
        <Icon name="bell" size={18} /> Notificaciones
        {unreadCount > 0 && (
          <span className="home-notifications__badge" aria-label={`${unreadCount} sin leer`}>
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="home-notifications__dropdown">
          <NotificationsPanel id="home-notifications-panel" onOpenGroup={onOpenGroup} onClose={close} />
        </div>
      )}
    </div>
  )
}

interface HomeProps {
  firstName: string
  onOpenGroup: (groupId: string) => void
}

export default function Home({ firstName, onOpenGroup }: HomeProps) {
  const dispatch = useAppDispatch()
  const token = useAppSelector((state) => state.auth.token)

  // Al entrar en el inicio se cargan los datos actualizados del usuario: foto y puntuación de confianza.
  // El login no devuelve la foto, y la puntuación cambia con los pagos y los grupos.
  useEffect(() => {
    if (token) void dispatch(fetchMe({ token }))
  }, [dispatch, token])

  return (
    <section className="dashboard-content" aria-labelledby="home-title">
      <header className="home-header">
        <h1 id="home-title">Hola, {firstName}</h1>
        <NotificationsMenu onOpenGroup={onOpenGroup} />
      </header>

      <div className="home-layout">
        <div className="home-column">
          <ProfilePanel />
          <HomePendingSummary onOpenGroup={onOpenGroup} />
        </div>

        <div className="home-side-column">
          <HomeStats />
        </div>
      </div>
    </section>
  )
}
