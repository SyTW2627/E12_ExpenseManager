import { createAsyncThunk, createSlice } from '@reduxjs/toolkit'
import { logout } from './authSlice'
import type { GroupMember } from './groupsSlice'

const PAYMENTS_URL = 'http://localhost:5000/api/payments'

export interface Payment {
  _id: string
  groupId: string
  payerId: GroupMember | string | null
  receiverId: GroupMember | string | null
  amount: number
  status: 'pending' | 'completed'
  createdAt: string
}

interface PaymentsState {
  items: Payment[]
  groupId: string | null
  loading: boolean
  error: string | null
  userItems: Payment[]
  userLoading: boolean
  userError: string | null
}

const initialState: PaymentsState = {
  items: [],
  groupId: null,
  loading: false,
  error: null,
  userItems: [],
  userLoading: false,
  userError: null,
}

async function request<T>(token: string, path: string, fallback: string, method = 'GET', body?: unknown) {
  let response: Response
  try {
    response = await fetch(`${PAYMENTS_URL}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new Error('No se pudo conectar con el servidor.')
  }
  if (response.status === 401) throw new Error('Tu sesión ha caducado. Vuelve a iniciar sesión.')
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message ?? fallback)
  if (!data) throw new Error('La respuesta del servidor no es válida.')
  return data as T
}

export const fetchGroupPayments = createAsyncThunk<Payment[], { token: string; groupId: string }>(
  'payments/fetchGroupPayments',
  ({ token, groupId }) =>
    request<Payment[]>(token, `?groupId=${encodeURIComponent(groupId)}`, 'No se pudieron obtener los pagos.')
)

export const fetchUserPayments = createAsyncThunk<Payment[], { token: string }>(
  'payments/fetchUserPayments',
  ({ token }) => request<Payment[]>(token, '', 'No se pudieron obtener los pagos pendientes.')
)

export const createPayment = createAsyncThunk<
  Payment,
  { token: string; groupId: string; receiverId: string; amount: number }
>('payments/createPayment', ({ token, ...payment }) =>
  request<Payment>(token, '', 'No se pudo registrar el pago.', 'POST', payment)
)

export const confirmPayment = createAsyncThunk<Payment, { token: string; id: string }>(
  'payments/confirmPayment',
  ({ token, id }) =>
    request<Payment>(token, `/${encodeURIComponent(id)}`, 'No se pudo confirmar el pago.', 'PATCH', { status: 'completed' })
)

export const cancelPayment = createAsyncThunk<Payment, { token: string; id: string }>(
  'payments/cancelPayment',
  ({ token, id }) => request<Payment>(token, `/${encodeURIComponent(id)}`, 'No se pudo cancelar el pago.', 'DELETE')
)

const paymentsSlice = createSlice({
  name: 'payments',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchGroupPayments.pending, (state, action) => {
        state.loading = true
        state.error = null
        if (state.groupId !== action.meta.arg.groupId) {
          state.items = []
          state.groupId = action.meta.arg.groupId
        }
      })
      .addCase(fetchGroupPayments.fulfilled, (state, action) => {
        if (state.groupId !== action.meta.arg.groupId) return
        state.loading = false
        state.items = action.payload
      })
      .addCase(fetchGroupPayments.rejected, (state, action) => {
        if (state.groupId !== action.meta.arg.groupId) return
        state.loading = false
        state.error = action.error.message ?? 'No se pudieron obtener los pagos.'
      })
      .addCase(fetchUserPayments.pending, (state) => {
        state.userLoading = true
        state.userError = null
      })
      .addCase(fetchUserPayments.fulfilled, (state, action) => {
        state.userLoading = false
        state.userItems = action.payload
      })
      .addCase(fetchUserPayments.rejected, (state, action) => {
        state.userLoading = false
        state.userError = action.error.message ?? 'No se pudieron obtener los pagos pendientes.'
      })
      .addCase(createPayment.fulfilled, (state, action) => {
        if (action.payload.groupId === state.groupId) state.items.push(action.payload)
        if (!state.userItems.some((item) => item._id === action.payload._id)) {
          state.userItems.push(action.payload)
        }
      })
      .addCase(confirmPayment.fulfilled, (state, action) => {
        const index = state.items.findIndex((item) => item._id === action.payload._id)
        if (index >= 0) state.items[index] = action.payload
        const userIndex = state.userItems.findIndex((item) => item._id === action.payload._id)
        if (userIndex >= 0) state.userItems[userIndex] = action.payload
      })
      .addCase(cancelPayment.fulfilled, (state, action) => {
        state.items = state.items.filter((item) => item._id !== action.payload._id)
        state.userItems = state.userItems.filter((item) => item._id !== action.payload._id)
      })
      .addCase(logout, () => initialState)
  },
})

export default paymentsSlice.reducer
