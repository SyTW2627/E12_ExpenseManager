import 'dotenv/config'
import express from 'express';
import cors from 'cors';

import { connectDatabase } from './db/mongoose.js'
import { authRouter } from './routes/authRouter.js';
import { userRouter } from './routes/userRouter.js';
import { groupRouter } from './routes/groupRouter.js';
import { paymentRouter } from './routes/paymentRouter.js';
import { expenseRouter } from './routes/expenseRouter.js';
import { notificationRouter } from './routes/notificationRouter.js';

// middleware de seguridad
import { verifyToken } from './middlewares/authMiddleware.js';
import { refreshAllTrustScores } from './utils/trustScore.js';

// Inicializar la aplicación de Express
const app = express();
app.disable('x-powered-by');

const allowedOrigins = (process.env.CORS_ORIGIN ?? 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error('Origen no permitido por CORS'));
    },
  })
); // Permite que el frontend autorizado se comunique con este backend
// Permite leer los datos en JSON. El límite es mayor que el por defecto para admitir fotos de perfil (máx. 2 MB)
app.use(express.json({ limit: '3mb' }));

app.use('/api/auth', authRouter);

// Rutas protegidas por el middleware de seguridad
app.use('/api', verifyToken, userRouter);
app.use('/api', verifyToken, groupRouter);
app.use('/api', verifyToken, paymentRouter);
app.use('/api', verifyToken, expenseRouter);
app.use('/api', verifyToken, notificationRouter);

// Ruta de prueba (cambiar)
app.get('/', (req, res) => {
  res.send('El servidor está corriendo correctamente.');
});

// Definir un puerto y levantar el servidor. Primero se conecta a la base de datos:
// si falla, connectDatabase() termina el proceso con un mensaje claro.
const PORT = process.env.PORT || 5000;

const start = async () => {
  if (!process.env.JWT_SECRET) {
    console.error('Falta la variable JWT_SECRET. Añádela al fichero server/.env.');
    process.exit(1);
  }

  await connectDatabase();
  // Corrige puntuaciones guardadas con datos antiguos o creados fuera de la API (p. ej. el seed)
  await refreshAllTrustScores();

  app.listen(PORT, () => {
    console.log(`Servidor corriendo correctamente en http://localhost:${PORT}`);
  });
};

start().catch((error: unknown) => {
  console.error('Error al iniciar el servidor:', error);
  process.exit(1);
});