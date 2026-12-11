import { configureStore, isRejected, type Middleware } from '@reduxjs/toolkit';
import { useDispatch, useSelector, type TypedUseSelectorHook } from 'react-redux';
import authReducer, { logout, setAuthError, SESSION_EXPIRED_MESSAGE } from './slices/authSlice';
import groupsReducer from './slices/groupsSlice';
import expensesReducer from './slices/expensesSlice';
import notificationsReducer from './slices/notificationsSlice';
import paymentsReducer from './slices/paymentsSlice';

/**
 * Si cualquier petición indica que la sesión ha caducado, se cierra la sesión y el login muestra el aviso.
 * Así no se quedan pantallas con errores ni datos de una sesión anterior, y deja de sondearse
 * al servidor con un token que ya no vale.
 */
const sessionExpiryMiddleware: Middleware = (api) => (next) => (action) => {
  const result = next(action);

  if (isRejected(action)) {
    const { payload, error } = action as { payload?: unknown; error?: { message?: string } };
    const expired = payload === SESSION_EXPIRED_MESSAGE || error?.message === SESSION_EXPIRED_MESSAGE;

    if (expired && api.getState().auth.isAuthenticated) {
      api.dispatch(logout());
      api.dispatch(setAuthError(SESSION_EXPIRED_MESSAGE));
    }
  }

  return result;
};

export const store = configureStore({
  reducer: {
    auth: authReducer,
    groups: groupsReducer,
    expenses: expensesReducer,
    notifications: notificationsReducer,
    payments: paymentsReducer,
  },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(sessionExpiryMiddleware),
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

export const useAppDispatch = () => useDispatch<AppDispatch>();
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;
