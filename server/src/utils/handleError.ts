import type { Response } from 'express';

interface HandleErrorOptions {
  defaultStatus?: number;
  fallback?: string;
  duplicateMessage?: string;
}

export const handleControllerError = (
  res: Response,
  error: unknown,
  options: HandleErrorOptions = {}
) => {
  const {
    defaultStatus = 500,
    fallback = defaultStatus === 400 ? 'Datos no válidos' : 'Error interno del servidor',
    duplicateMessage = 'El registro ya existe',
  } = options;

  const err = error as {
    name?: string;
    code?: number;
    errors?: Record<string, { message?: string }>;
  };

  if (err?.name === 'ValidationError') {
    const firstMsg = Object.values(err.errors ?? {})[0]?.message;
    return res.status(400).json({ message: firstMsg ?? 'Datos no válidos' });
  }
  if (err?.name === 'CastError') {
    return res.status(400).json({ message: 'Identificador no válido' });
  }
  if (err?.code === 11000) {
    return res.status(409).json({ message: duplicateMessage });
  }

  if (defaultStatus >= 500) {
    console.error(error);
  }
  return res.status(defaultStatus).json({ message: fallback });
};
