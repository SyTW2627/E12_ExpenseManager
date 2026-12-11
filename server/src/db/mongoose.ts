import { connect } from 'mongoose';

const CONNECTION_TIMEOUT_MS = 5000;

/**
 * Conecta con MongoDB. Si no se puede conectar, muestra un mensaje claro y termina el proceso,
 * en lugar de dejar el servidor colgado durante el tiempo de espera por defecto de Mongoose.
 */
export const connectDatabase = async (): Promise<void> => {
  const url = process.env.MONGODB_URL;

  if (!url) {
    console.error('Falta la variable MONGODB_URL. Añádela al fichero server/.env.');
    process.exit(1);
  }

  try {
    await connect(url, { serverSelectionTimeoutMS: CONNECTION_TIMEOUT_MS });
    console.log('Conectado a MongoDB');
  } catch {
    // No se muestra la URL completa por si contiene credenciales
    const host = url.replace(/^.*@/, '');
    console.error(`No se pudo conectar a MongoDB en ${host}.`);
    console.error('Comprueba que MongoDB está en marcha. Desde la raíz del proyecto: docker compose up -d');
    process.exit(1);
  }
};
