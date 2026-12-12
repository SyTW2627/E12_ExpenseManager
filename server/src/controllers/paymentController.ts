import type { Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { Payment } from '../models/payment.js';
import { Expense } from '../models/expense.js';
import { Group } from '../models/group.js';
import { Notification } from '../models/notification.js';
import { calculateBalances, planSettles, simplifyDebts, subtractPayment, toPlan } from '../utils/simplifyDebts.js';
import { refreshTrustScores } from '../utils/trustScore.js';
import { handleControllerError } from '../utils/handleError.js';
import type { AuthRequest } from '../middlewares/authMiddleware.js';

export const createPayment = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.id;

    // Solo se aceptan estos campos del body; payerId y status los decide el servidor
    const { groupId, receiverId, amount } = req.body;

    if (!isValidObjectId(groupId) || !isValidObjectId(receiverId)) {
      return res.status(400).send({ message: 'groupId y receiverId deben ser identificadores válidos' });
    }

    if (receiverId === userId) {
      return res.status(400).send({ message: 'No puedes hacerte un pago a ti mismo' });
    }

    const group = await Group.findById(groupId);
    if (!group) {
      return res.status(404).send({ message: 'Grupo no encontrado' });
    }

    // Tanto el pagador como el receptor deben pertenecer al grupo
    const isGroupMember = (id: string) =>
      group.members.some((m) => m.toString() === id) || group.createdBy.toString() === id;

    if (!isGroupMember(userId!)) {
      return res.status(403).send({ message: 'No perteneces a este grupo' });
    }
    if (!isGroupMember(receiverId)) {
      return res.status(400).send({ message: 'El receptor no pertenece a este grupo' });
    }

    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return res.status(400).send({ message: 'El importe del pago debe ser mayor que 0' });
    }

    const expenses = await Expense.find({ groupId });
    const groupPayments = await Payment.find({ groupId });
    const memberIds = [...new Set([...group.members.map((m) => m.toString()), group.createdBy.toString()])];
    const completedPayments = groupPayments.filter((p) => p.status === 'completed');
    const balances = calculateBalances(expenses, completedPayments, memberIds);
    const savedPlan = toPlan(group.settlement);
    const transactions = planSettles(savedPlan, balances) ? savedPlan : simplifyDebts(balances);

    const myBalanceCents = balances.get(userId!) ?? 0;
    const receiverBalanceCents = balances.get(receiverId) ?? 0;
    const myPending = groupPayments.filter(
      (p) => p.status === 'pending' && p.payerId.toString() === userId
    );
    const pendingTotalCents = myPending.reduce((acc, p) => acc + Math.round(Number(p.amount) * 100), 0);
    const pendingToReceiverCents = myPending
      .filter((p) => p.receiverId.toString() === receiverId)
      .reduce((acc, p) => acc + Math.round(Number(p.amount) * 100), 0);

    const plannedLine = transactions.find((t) => t.from === userId && t.to === receiverId);
    const lineLimitCents = plannedLine
      ? Math.round(plannedLine.amount * 100) - pendingToReceiverCents
      : Math.min(-myBalanceCents, receiverBalanceCents) - pendingToReceiverCents;
    const remainingCents = Math.min(lineLimitCents, -myBalanceCents - pendingTotalCents);
    const amountCents = Math.round(numericAmount * 100);

    if (myBalanceCents >= 0 || receiverBalanceCents <= 0 || remainingCents <= 0) {
      return res.status(400).send({ message: 'No tienes deuda pendiente con este miembro en el grupo' });
    }
    if (amountCents > remainingCents) {
      return res.status(400).send({
        message: `El importe supera tu deuda pendiente con este miembro (máximo ${(remainingCents / 100).toFixed(2)} €)`,
      });
    }

    // Asignar al usuario autenticado como payerId
    const payment = new Payment({
      groupId,
      receiverId,
      amount: amountCents / 100,
      payerId: userId,
    });

    await payment.save();
    await refreshTrustScores([payment.payerId.toString(), payment.receiverId.toString()]);
    await payment.populate('payerId', 'name email');
    await payment.populate('receiverId', 'name email');

    const payerName = (payment.payerId as unknown as { name?: string })?.name || 'Un miembro';
    const formattedAmount = `${Number(payment.amount).toFixed(2).replace('.', ',')} €`;

    try {
      await Notification.create({
        userId: receiverId,
        groupId,
        type: 'payment_created',
        message: `${payerName} ha registrado un pago de ${formattedAmount} para ti. Confírmalo cuando lo recibas.`,
      });
    } catch {
      // No bloquear la creación del pago si falla el aviso
    }

    res.status(201).send(payment);
  } catch (error) {
    handleControllerError(res, error, { defaultStatus: 400 });
  }
};

export const getPayments = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.id;

    // Solo devolver pagos donde el usuario sea pagador o receptor
    const filter: Record<string, unknown> = {
      $or: [{ payerId: userId }, { receiverId: userId }],
    };

    if (req.query.groupId) filter.groupId = req.query.groupId.toString();
    if (req.query.payerId) filter.payerId = req.query.payerId.toString();
    if (req.query.receiverId) filter.receiverId = req.query.receiverId.toString();

    const payments = await Payment.find(filter)
      .populate('payerId', 'name email')
      .populate('receiverId', 'name email');

    res.status(200).send(payments);
  } catch (error) {
    handleControllerError(res, error);
  }
};

export const getPaymentById = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.id;

    const payment = await Payment.findById(req.params.id)
      .populate('payerId', 'name email')
      .populate('receiverId', 'name email');

    if (!payment) {
      return res.status(404).send({ message: 'Pago no encontrado' });
    }

    // Solo permitir ver el pago si el usuario participa en él (emisor o receptor).
    // Tras el populate, payerId y receiverId son documentos, por eso se compara su _id.
    const isPayer = payment.payerId._id.toString() === userId;
    const isReceiver = payment.receiverId._id.toString() === userId;

    if (!isPayer && !isReceiver) {
      return res.status(403).send({ message: 'No tienes permiso para ver este pago' });
    }

    res.status(200).send(payment);
  } catch (error) {
    handleControllerError(res, error);
  }
};

export const updatePayment = async (req: AuthRequest, res: Response) => {
  // Solo se permite actualizar el estado del pago (por ejemplo, para confirmarlo como completado)
  const allowedUpdates = ['status'];
  const updates = Object.keys(req.body);
  const isValidOperation = updates.every((update) => allowedUpdates.includes(update));

  if (!isValidOperation) {
    return res.status(400).send({ message: 'Actualización no permitida' });
  }

  try {
    const userId = req.user?.id;

    const payment = await Payment.findById(req.params.id);
    if (!payment) {
      return res.status(404).send({ message: 'Pago no encontrado' });
    }

    // Solo el receptor puede confirmar que ha recibido el pago
    if (payment.receiverId.toString() !== userId) {
      return res.status(403).send({ message: 'Solo el receptor puede confirmar este pago' });
    }

    // El único cambio de estado permitido es de pending a completed
    if (req.body.status !== 'completed') {
      return res.status(400).send({ message: 'Solo se puede marcar el pago como completado' });
    }
    if (payment.status === 'completed') {
      return res.status(400).send({ message: 'El pago ya está completado' });
    }

    payment.status = 'completed';
    await payment.save();
    await refreshTrustScores([payment.payerId.toString(), payment.receiverId.toString()]);

    try {
      const group = await Group.findById(payment.groupId);
      if (group?.settlement) {
        const settlement = subtractPayment(toPlan(group.settlement), payment);
        await Group.updateOne({ _id: group._id }, { $set: { settlement } }, { timestamps: false });
      }
    } catch {
      // No bloquear la confirmación: si el plan no cuadra se rehace al consultar los saldos
    }

    await payment.populate('payerId', 'name email');
    await payment.populate('receiverId', 'name email');

    const payerIdStr =
      (payment.payerId as unknown as { _id?: { toString(): string } })._id?.toString() ??
      payment.payerId.toString();
    const receiverName = (payment.receiverId as unknown as { name?: string })?.name || 'El receptor';
    const formattedAmount = `${Number(payment.amount).toFixed(2).replace('.', ',')} €`;

    try {
      await Notification.create({
        userId: payerIdStr,
        groupId: payment.groupId,
        type: 'payment_completed',
        message: `${receiverName} ha confirmado tu pago de ${formattedAmount}.`,
      });
    } catch {
      // No bloquear la confirmación del pago si falla el aviso
    }

    res.status(200).send(payment);
  } catch (error) {
    handleControllerError(res, error, { defaultStatus: 400 });
  }
};

export const deletePayment = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.id;

    const payment = await Payment.findById(req.params.id);
    if (!payment) {
      return res.status(404).send({ message: 'Pago no encontrado' });
    }

    // Solo el pagador que emitió el pago puede cancelarlo/eliminarlo
    if (payment.payerId.toString() !== userId) {
      return res.status(403).send({ message: 'Solo quien emitió el pago puede eliminarlo' });
    }

    // Un pago ya confirmado por el receptor no se puede eliminar
    if (payment.status === 'completed') {
      return res.status(400).send({ message: 'No se puede eliminar un pago ya completado' });
    }

    const involvedUsers = [payment.payerId.toString(), payment.receiverId.toString()];
    await payment.deleteOne();
    await refreshTrustScores(involvedUsers);
    res.status(200).send(payment);
  } catch (error) {
    handleControllerError(res, error);
  }
};