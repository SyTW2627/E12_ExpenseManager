import { createAsyncThunk, createSlice } from '@reduxjs/toolkit'
import { logout, SESSION_EXPIRED_MESSAGE } from './authSlice'

// El backend devuelve members y createdBy poblados ({ _id, name, email, trustScore }).
// Se admite también el id como string por si alguna ruta no los puebla.
export interface GroupMember {
  _id: string
  name: string
  email: string
  trustScore?: number
}

export interface Group {
  _id: string
  name: string
  description?: string
  inviteCode?: string
  createdBy: GroupMember | string
  members: (GroupMember | string)[]
  createdAt: string
  updatedAt: string
}

interface GroupsState {
  items: Group[]
  loading: boolean
  error: string | null
  joining: boolean
  joinError: string | null
  joinMessage: string | null
  creating: boolean
  createError: string | null
  createMessage: string | null
}

const initialState: GroupsState = {
  items: [],
  loading: false,
  error: null,
  joining: false,
  joinError: null,
  joinMessage: null,
  creating: false,
  createError: null,
  createMessage: null,
}

// El token viene de authSlice. El backend deduce el usuario del JWT.
export const fetchMyGroups = createAsyncThunk<Group[], string, { rejectValue: string }>(
  'groups/fetchMyGroups',
  async (token, { rejectWithValue }) => {
    try {
      const response = await fetch('http://localhost:5000/api/groups', {
        headers: { Authorization: `Bearer ${token}` },
      })

      if (!response.ok) {
        return rejectWithValue(
          response.status === 401
            ? SESSION_EXPIRED_MESSAGE
            : 'No se pudieron obtener tus grupos.'
        )
      }

      const groups: unknown = await response.json()
      if (!Array.isArray(groups)) {
        return rejectWithValue('La respuesta del servidor no es válida.')
      }
      return groups as Group[]
    } catch {
      return rejectWithValue('No se pudo conectar con el servidor.')
    }
  }
)

interface JoinGroupArgs {
  token: string
  inviteCode: string
}

interface JoinGroupResult {
  message: string
  group: Group
}

// POST /api/groups/join con { inviteCode }. El backend añade al usuario del JWT a los miembros.
export const joinGroup = createAsyncThunk<JoinGroupResult, JoinGroupArgs, { rejectValue: string }>(
  'groups/joinGroup',
  async ({ token, inviteCode }, { rejectWithValue }) => {
    try {
      const response = await fetch('http://localhost:5000/api/groups/join', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ inviteCode: inviteCode.trim().toUpperCase() }),
      })

      const data: { message?: string; group?: Group } = await response.json().catch(() => ({}))

      if (!response.ok) {
        if (response.status === 401) {
          return rejectWithValue(SESSION_EXPIRED_MESSAGE)
        }
        return rejectWithValue(data.message ?? 'No se pudo unir al grupo.')
      }

      if (!data.group) {
        return rejectWithValue('La respuesta del servidor no es válida.')
      }
      return {
        message: data.message ?? 'Te has unido al grupo correctamente',
        group: data.group,
      }
    } catch {
      return rejectWithValue('No se pudo conectar con el servidor.')
    }
  }
)

interface CreateGroupArgs {
  token: string
  name: string
  description: string
}

export const createGroup = createAsyncThunk<Group, CreateGroupArgs, { rejectValue: string }>(
  'groups/createGroup',
  async ({ token, name, description }, { rejectWithValue }) => {
    try {
      const response = await fetch('http://localhost:5000/api/groups', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ name, ...(description ? { description } : {}) }),
      })

      const data: Partial<Group> & { message?: string } = await response.json().catch(() => ({}))

      if (!response.ok) {
        if (response.status === 401) {
          return rejectWithValue(SESSION_EXPIRED_MESSAGE)
        }
        return rejectWithValue('No se pudo crear el grupo.')
      }

      if (!data._id) {
        return rejectWithValue('La respuesta del servidor no es válida.')
      }
      return data as Group
    } catch {
      return rejectWithValue('No se pudo conectar con el servidor.')
    }
  }
)

export const deleteGroup = createAsyncThunk<string, { token: string; groupId: string }, { rejectValue: string }>(
  'groups/deleteGroup',
  async ({ token, groupId }, { rejectWithValue }) => {
    try {
      const response = await fetch(`http://localhost:5000/api/groups/${encodeURIComponent(groupId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })

      if (!response.ok) {
        if (response.status === 401) return rejectWithValue(SESSION_EXPIRED_MESSAGE)
        const data: { message?: string } = await response.json().catch(() => ({}))
        return rejectWithValue(data.message ?? 'No se pudo eliminar el grupo.')
      }
      return groupId
    } catch {
      return rejectWithValue('No se pudo conectar con el servidor.')
    }
  }
)

export const updateGroup = createAsyncThunk<
  Group,
  { token: string; groupId: string; name: string; description: string },
  { rejectValue: string }
>('groups/updateGroup', async ({ token, groupId, name, description }, { rejectWithValue }) => {
  try {
    const response = await fetch(`http://localhost:5000/api/groups/${encodeURIComponent(groupId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ name, description }),
    })

    const data: Partial<Group> & { message?: string } = await response.json().catch(() => ({}))

    if (!response.ok) {
      if (response.status === 401) return rejectWithValue(SESSION_EXPIRED_MESSAGE)
      return rejectWithValue(data.message ?? 'No se pudo actualizar el grupo.')
    }

    if (!data._id) {
      return rejectWithValue('La respuesta del servidor no es válida.')
    }
    return data as Group
  } catch {
    return rejectWithValue('No se pudo conectar con el servidor.')
  }
})

const groupsSlice = createSlice({
  name: 'groups',
  initialState,
  reducers: {
    clearJoinStatus: (state) => {
      state.joinError = null
      state.joinMessage = null
    },
    clearCreateGroupStatus: (state) => {
      state.createError = null
      state.createMessage = null
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchMyGroups.pending, (state) => {
        state.loading = true
        state.error = null
        state.items = []
      })
      .addCase(fetchMyGroups.fulfilled, (state, action) => {
        state.loading = false
        state.items = action.payload
      })
      .addCase(fetchMyGroups.rejected, (state, action) => {
        state.loading = false
        state.error = action.payload ?? 'Error al cargar los grupos.'
      })
      .addCase(joinGroup.pending, (state) => {
        state.joining = true
        state.joinError = null
        state.joinMessage = null
      })
      .addCase(joinGroup.fulfilled, (state, action) => {
        state.joining = false
        state.joinMessage = action.payload.message
        const { group } = action.payload
        const index = state.items.findIndex((item) => item._id === group._id)
        if (index >= 0) state.items[index] = group
        else state.items.push(group)
      })
      .addCase(joinGroup.rejected, (state, action) => {
        state.joining = false
        state.joinError = action.payload ?? 'Error al unirse al grupo.'
      })
      .addCase(createGroup.pending, (state) => {
        state.creating = true
        state.createError = null
        state.createMessage = null
      })
      .addCase(createGroup.fulfilled, (state, action) => {
        state.creating = false
        state.createMessage = `Grupo "${action.payload.name}" creado correctamente.`
        state.items.push(action.payload)
      })
      .addCase(createGroup.rejected, (state, action) => {
        state.creating = false
        state.createError = action.payload ?? 'Error al crear el grupo.'
      })
      .addCase(deleteGroup.fulfilled, (state, action) => {
        state.items = state.items.filter((item) => item._id !== action.payload)
      })
      .addCase(updateGroup.fulfilled, (state, action) => {
        const index = state.items.findIndex((item) => item._id === action.payload._id)
        if (index >= 0) state.items[index] = action.payload
      })
      .addCase(logout, () => initialState)
  },
})

export const { clearJoinStatus, clearCreateGroupStatus } = groupsSlice.actions
export default groupsSlice.reducer
