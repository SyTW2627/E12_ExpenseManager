import { createSlice, createAsyncThunk, type PayloadAction } from '@reduxjs/toolkit';

const API_BASE_URL = 'http://localhost:5000/api/auth';

// Mensaje que muestran todas las peticiones cuando el token ya no es válido.
// El store cierra la sesión automáticamente al recibirlo (ver store/index.ts).
export const SESSION_EXPIRED_MESSAGE = 'Tu sesión ha caducado. Vuelve a iniciar sesión.';

export interface User {
  id?: string;
  _id?: string;
  name: string;
  email: string;
  // Foto de perfil como data URL (data:image/...;base64,...). Cadena vacía si no tiene.
  avatar?: string;
  // Puntuación de confianza (0-100), calculada por el servidor
  trustScore?: number;
}

export interface AuthState {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  loading: boolean;
  error: string | null;
  notice: string | null;
  profileSaving: boolean;
  profileError: string | null;
  profileNotice: string | null;
  deletingAccount: boolean;
  deleteError: string | null;
  passwordSaving: boolean;
  passwordError: string | null;
  passwordNotice: string | null;
  avatarSaving: boolean;
  avatarError: string | null;
}

// Recuperar sesión en el navegador si existe
const loadStoredSession = (): { token: string | null; user: User | null } => {
  const token = localStorage.getItem('token');
  const rawUser = localStorage.getItem('user');

  if (!token) {
    return { token: null, user: null };
  }

  if (!rawUser) {
    return { token, user: null };
  }

  try {
    const parsed = JSON.parse(rawUser);
    if (parsed && typeof parsed === 'object') {
      return { token, user: parsed as User };
    }
  } catch {
    // Si los datos persistidos están corruptos, se limpia la sesión en lugar de romper el arranque
  }

  localStorage.removeItem('user');
  localStorage.removeItem('token');
  return { token: null, user: null };
};

const storedSession = loadStoredSession();

const initialState: AuthState = {
  user: storedSession.user,
  token: storedSession.token,
  isAuthenticated: Boolean(storedSession.token),
  loading: false,
  error: null,
  notice: null,
  profileSaving: false,
  profileError: null,
  profileNotice: null,
  deletingAccount: false,
  deleteError: null,
  passwordSaving: false,
  passwordError: null,
  passwordNotice: null,
  avatarSaving: false,
  avatarError: null,
};

const USERS_URL = 'http://localhost:5000/api/users';

// Acción para iniciar sesión
export const loginUser = createAsyncThunk(
  'auth/loginUser',
  async (credentials: { email: string; password: string }, { rejectWithValue }) => {
    try {
      const response = await fetch(`${API_BASE_URL}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(credentials),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        return rejectWithValue(data.message || 'Credenciales incorrectas');
      }

      // Guardar token y usuario en localStorage
      if (data.token) localStorage.setItem('token', data.token);
      if (data.user) localStorage.setItem('user', JSON.stringify(data.user));

      return data;
    } catch {
      return rejectWithValue('Error de conexión con el servidor');
    }
  }
);

// Acción para registrar un nuevo usuario
export const registerUser = createAsyncThunk(
  'auth/registerUser',
  async (userData: { name: string; email: string; password: string }, { rejectWithValue }) => {
    try {
      const response = await fetch(`${API_BASE_URL}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(userData),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        return rejectWithValue(data.message || 'Error en el registro');
      }

      // Si el backend devuelve token al registrar, lo persistimos
      if (data.token) localStorage.setItem('token', data.token);
      if (data.user) localStorage.setItem('user', JSON.stringify(data.user));

      return data;
    } catch {
      return rejectWithValue('Error de conexión con el servidor');
    }
  }
);

// PATCH /api/users/:id. El backend solo permite cambiar el nombre y el correo.
export const updateProfile = createAsyncThunk<
  { name: string; email: string },
  { token: string; userId: string; name: string; email: string },
  { rejectValue: string }
>('auth/updateProfile', async ({ token, userId, name, email }, { rejectWithValue }) => {
  try {
    const response = await fetch(`${USERS_URL}/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name, email }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      if (response.status === 401) return rejectWithValue(SESSION_EXPIRED_MESSAGE);
      if (response.status === 409 || data.code === 11000) {
        return rejectWithValue('Ese correo electrónico ya está en uso.');
      }
      return rejectWithValue(data.message ?? 'No se pudo actualizar el perfil.');
    }

    return { name: data.name ?? name, email: data.email ?? email };
  } catch {
    return rejectWithValue('No se pudo conectar con el servidor.');
  }
});

// DELETE /api/users/:id. Después hay que cerrar la sesión con logout().
export const deleteAccount = createAsyncThunk<void, { token: string; userId: string }, { rejectValue: string }>(
  'auth/deleteAccount',
  async ({ token, userId }, { rejectWithValue }) => {
    try {
      const response = await fetch(`${USERS_URL}/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        if (response.status === 401) return rejectWithValue(SESSION_EXPIRED_MESSAGE);
        return rejectWithValue(data.message ?? 'No se pudo eliminar la cuenta.');
      }
    } catch {
      return rejectWithValue('No se pudo conectar con el servidor.');
    }
  }
);

// GET /api/users/me. Devuelve la foto y la puntuación de confianza actualizadas.
// El login no devuelve la foto, así que se carga al abrir el inicio.
export const fetchMe = createAsyncThunk<
  { avatar: string; trustScore: number | undefined },
  { token: string },
  { rejectValue: string }
>('auth/fetchMe', async ({ token }, { rejectWithValue }) => {
    try {
      const response = await fetch(`${USERS_URL}/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) return rejectWithValue(SESSION_EXPIRED_MESSAGE);
      if (!response.ok) return rejectWithValue(data.message ?? 'No se pudo cargar tu perfil.');
      return {
        avatar: typeof data.avatar === 'string' ? data.avatar : '',
        trustScore: typeof data.trustScore === 'number' ? data.trustScore : undefined,
      };
    } catch {
      return rejectWithValue('No se pudo conectar con el servidor.');
    }
  }
);

// PATCH /api/users/:id/password
export const updatePassword = createAsyncThunk<
  string,
  { token: string; userId: string; currentPassword: string; newPassword: string },
  { rejectValue: string }
>('auth/updatePassword', async ({ token, userId, currentPassword, newPassword }, { rejectWithValue }) => {
  try {
    const response = await fetch(`${USERS_URL}/${encodeURIComponent(userId)}/password`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      if (response.status === 401) return rejectWithValue(SESSION_EXPIRED_MESSAGE);
      return rejectWithValue(data.message ?? 'No se pudo cambiar la contraseña.');
    }

    return data.message ?? 'Contraseña actualizada correctamente.';
  } catch {
    return rejectWithValue('No se pudo conectar con el servidor.');
  }
});

// PATCH /api/users/:id/avatar. Con null se elimina la foto.
export const updateAvatar = createAsyncThunk<
  string,
  { token: string; userId: string; avatar: string | null },
  { rejectValue: string }
>('auth/updateAvatar', async ({ token, userId, avatar }, { rejectWithValue }) => {
  try {
    const response = await fetch(`${USERS_URL}/${encodeURIComponent(userId)}/avatar`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ avatar }),
    });
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      if (response.status === 401) return rejectWithValue(SESSION_EXPIRED_MESSAGE);
      return rejectWithValue(data.message ?? 'No se pudo actualizar la foto de perfil.');
    }

    return typeof data.avatar === 'string' ? data.avatar : '';
  } catch {
    return rejectWithValue('No se pudo conectar con el servidor.');
  }
});

export const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    logout: (state) => {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      state.user = null;
      state.token = null;
      state.isAuthenticated = false;
      state.error = null;
      state.notice = null;
      state.profileError = null;
      state.profileNotice = null;
      state.deleteError = null;
      state.passwordError = null;
      state.passwordNotice = null;
      state.avatarError = null;
    },
    clearFeedback: (state) => {
      state.error = null;
      state.notice = null;
    },
    // Muestra un aviso en la pantalla de login (por ejemplo, tras caducar la sesión)
    setAuthError: (state, action: PayloadAction<string>) => {
      state.error = action.payload;
    },
    clearProfileFeedback: (state) => {
      state.profileError = null;
      state.profileNotice = null;
      state.deleteError = null;
      state.passwordError = null;
      state.passwordNotice = null;
      state.avatarError = null;
    },
  },
  extraReducers: (builder) => {
    // LoginUser
    builder
      .addCase(loginUser.pending, (state) => {
        state.loading = true;
        state.error = null;
        state.notice = null;
      })
      .addCase(loginUser.fulfilled, (state, action: PayloadAction<{ user: User; token?: string; message?: string }>) => {
        state.loading = false;
        state.isAuthenticated = true;
        state.user = action.payload.user;
        state.token = action.payload.token ?? null;
        state.notice = action.payload.message || '¡Inicio de sesión exitoso!';
        state.error = null;
      })
      .addCase(loginUser.rejected, (state, action) => {
        state.loading = false;
        state.error = (action.payload as string) || 'No se pudo iniciar sesión';
      });

    // RegisterUser
    builder
      .addCase(registerUser.pending, (state) => {
        state.loading = true;
        state.error = null;
        state.notice = null;
      })
      .addCase(registerUser.fulfilled, (state, action: PayloadAction<{ user: User; token?: string; message?: string }>) => {
        state.loading = false;
        if (action.payload.token) {
          state.isAuthenticated = true;
          state.token = action.payload.token;
        }
        state.user = action.payload.user;
        state.notice = action.payload.message || '¡Cuenta creada con éxito!';
        state.error = null;
      })
      .addCase(registerUser.rejected, (state, action) => {
        state.loading = false;
        state.error = (action.payload as string) || 'No se pudo registrar la cuenta';
      });

    // Perfil
    builder
      .addCase(updateProfile.pending, (state) => {
        state.profileSaving = true;
        state.profileError = null;
        state.profileNotice = null;
      })
      .addCase(updateProfile.fulfilled, (state, action) => {
        state.profileSaving = false;
        if (state.user) {
          state.user = { ...state.user, ...action.payload };
          localStorage.setItem('user', JSON.stringify(state.user));
        }
        state.profileNotice = 'Perfil actualizado correctamente.';
      })
      .addCase(updateProfile.rejected, (state, action) => {
        state.profileSaving = false;
        state.profileError = action.payload ?? 'No se pudo actualizar el perfil.';
      })
      .addCase(deleteAccount.pending, (state) => {
        state.deletingAccount = true;
        state.deleteError = null;
      })
      .addCase(deleteAccount.fulfilled, (state) => {
        state.deletingAccount = false;
      })
      .addCase(deleteAccount.rejected, (state, action) => {
        state.deletingAccount = false;
        state.deleteError = action.payload ?? 'No se pudo eliminar la cuenta.';
      });

    // Foto de perfil
    builder
      .addCase(fetchMe.fulfilled, (state, action) => {
        if (state.user) {
          state.user = {
            ...state.user,
            avatar: action.payload.avatar,
            trustScore: action.payload.trustScore ?? state.user.trustScore,
          };
          localStorage.setItem('user', JSON.stringify(state.user));
        }
      })
      .addCase(updateAvatar.pending, (state) => {
        state.avatarSaving = true;
        state.avatarError = null;
      })
      .addCase(updateAvatar.fulfilled, (state, action) => {
        state.avatarSaving = false;
        if (state.user) {
          state.user = { ...state.user, avatar: action.payload };
          localStorage.setItem('user', JSON.stringify(state.user));
        }
      })
      .addCase(updateAvatar.rejected, (state, action) => {
        state.avatarSaving = false;
        state.avatarError = action.payload ?? 'No se pudo actualizar la foto de perfil.';
      });

    // Contraseña
    builder
      .addCase(updatePassword.pending, (state) => {
        state.passwordSaving = true;
        state.passwordError = null;
        state.passwordNotice = null;
      })
      .addCase(updatePassword.fulfilled, (state, action) => {
        state.passwordSaving = false;
        state.passwordNotice = action.payload;
      })
      .addCase(updatePassword.rejected, (state, action) => {
        state.passwordSaving = false;
        state.passwordError = action.payload ?? 'No se pudo cambiar la contraseña.';
      });
  },
});

export const { logout, clearFeedback, clearProfileFeedback, setAuthError } = authSlice.actions;
export default authSlice.reducer;