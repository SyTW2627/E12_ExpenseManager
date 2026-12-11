import { Payment } from '../models/payment.js';
import { Group } from '../models/group.js';
import { User } from '../models/user.js';

/**
 * Calcula la puntuación de confianza (0-100) de un usuario.
 * - Un usuario sin pagos ni grupos (nuevo) tiene 0.
 * - Hasta 85 puntos según el porcentaje de pagos completados, contando los pagos en los que participa
 *   como pagador o receptor. Sin pagos se considera el 100 %.
 * - Hasta 15 puntos por participar en grupos: 5 por grupo, con un máximo de 15.
 */
export const computeTrustScore = (completedPayments: number, totalPayments: number, groupsCount: number): number => {
  if (totalPayments === 0 && groupsCount === 0) return 0;

  const completedRate = totalPayments > 0 ? completedPayments / totalPayments : 1;
  const groupBonus = Math.min(groupsCount * 5, 15);
  return Math.round(Math.min(100, completedRate * 85 + groupBonus));
};

/**
 * Recalcula y guarda la puntuación de confianza de los usuarios indicados.
 * Si falla, solo se registra el error: la operación que lo ha provocado no debe fallar por ello.
 */
export const refreshTrustScores = async (userIds: string[]): Promise<void> => {
  const uniqueIds = [...new Set(userIds.map(String))];

  try {
    for (const userId of uniqueIds) {
      const payments = await Payment.find({ $or: [{ payerId: userId }, { receiverId: userId }] })
        .select('status')
        .lean();
      const completed = payments.filter((payment) => payment.status === 'completed').length;
      const groupsCount = await Group.countDocuments({ $or: [{ members: userId }, { createdBy: userId }] });

      await User.updateOne(
        { _id: userId },
        { $set: { trustScore: computeTrustScore(completed, payments.length, groupsCount) } }
      );
    }
  } catch (error) {
    console.error('No se pudo actualizar la confianza de los usuarios:', error);
  }
};

/**
 * Recalcula la puntuación de confianza de todos los usuarios.
 * Se usa al arrancar el servidor y al poblar la base de datos, porque esos datos no pasan por los
 * controladores (y los usuarios antiguos se crearon con otro valor por defecto).
 */
export const refreshAllTrustScores = async (): Promise<void> => {
  const users = await User.find().select('_id').lean();
  await refreshTrustScores(users.map((user) => user._id.toString()));
};
