import type { Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { Group } from '../models/group.js';
import { Expense } from '../models/expense.js';
import { Payment } from '../models/payment.js';
import { Notification } from '../models/notification.js';
import { User } from '../models/user.js';
import { calculateBalances } from '../utils/simplifyDebts.js';
import { refreshTrustScores } from '../utils/trustScore.js';
import { handleControllerError } from '../utils/handleError.js';
import type { AuthRequest } from '../middlewares/authMiddleware.js';

export const createGroup = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    const { name, description, members: rawMembers } = req.body ?? {};

    if (
      rawMembers !== undefined &&
      (!Array.isArray(rawMembers) || rawMembers.some((m) => typeof m !== 'string' || !isValidObjectId(m)))
    ) {
      return res.status(400).send({ message: 'Los miembros indicados no son válidos' });
    }

    const members = [...new Set([...(Array.isArray(rawMembers) ? rawMembers : []), ...(userId ? [userId] : [])])];
    const otherMembers = members.filter((id) => id !== userId);
    if (otherMembers.length > 0) {
      const existingCount = await User.countDocuments({ _id: { $in: otherMembers } });
      if (existingCount !== otherMembers.length) {
        return res.status(400).send({ message: 'Uno o más miembros indicados no existen' });
      }
    }

    const group = new Group({
      name,
      ...(description !== undefined ? { description } : {}),
      createdBy: userId,
      members,
    });

    await group.save();
    await refreshTrustScores(members);
    await group.populate('members', 'name email trustScore');
    await group.populate('createdBy', 'name email trustScore');

    res.status(201).send(group);
  } catch (error) {
    handleControllerError(res, error, { defaultStatus: 400 });
  }
};

/**
 * Función para unirse a un grupo mediante un código de invitación.
 */
export const joinGroup = async (req: AuthRequest, res: Response) => {
  try {
    const { inviteCode } = req.body;

    // Extraemos el ID del usuario del middleware
    const userId = req.user?.id;
    if (!inviteCode) {
      return res.status(400).send({ message: 'El código de invitación es obligatorio' });
    }

    // Buscamos el grupo utilizando el código de invitación
    const group = await Group.findOne({
      inviteCode: inviteCode.trim().toUpperCase()
    });
    if (!group) {
      return res.status(404).send({ message: 'Código de invitación inválido o grupo no encontrado' });
    }

    // Comprobar si el usuario ya está en el array de miembros
    const isAlreadyMember = group.members.some(memberId => memberId.toString() === userId);
    if (isAlreadyMember) {
      return res.status(400).send({ message: 'Ya eres miembro de este grupo' });
    }

    // Añadir el ID del usuario y guardar
    group.members.push(userId as any);
    await group.save();
    await refreshTrustScores([userId!]);

    // Se pueblan los campos igual que en GET /groups para que el cliente reciba el mismo formato
    await group.populate('members', 'name email trustScore');
    await group.populate('createdBy', 'name email trustScore');

    res.status(200).send({
      message: 'Te has unido al grupo correctamente',
      group
    });
  } catch (error) {
    handleControllerError(res, error);
  }
};

export const getGroups = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).send({ message: 'Usuario no autenticado' });
    }

    // Se buscan los grupos en los que el usuario esté en la lista de miembros o sea el creador
    const groups = await Group.find({
      $or: [{ members: userId as any }, { createdBy: userId as any }]
    })
      .populate('members', 'name email trustScore')
      .populate('createdBy', 'name email trustScore');

    res.status(200).send(groups);
  } catch (error) {
    handleControllerError(res, error);
  }
};

export const getGroupById = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    const group = await Group.findById(req.params.id)
      .populate('members', 'name email trustScore')
      .populate('createdBy', 'name email trustScore');

    if (!group) {
      return res.status(404).send({ message: 'Grupo no encontrado' });
    }

    // Verificar si el usuario es miembro o creador del grupo
    const isMember = group.members.some((m: any) => m?._id?.toString() === userId || m?.toString() === userId);
    const isCreator = group.createdBy?._id?.toString() === userId;

    if (!isMember && !isCreator) {
      return res.status(403).send({ message: 'No tienes permiso para ver este grupo' });
    }

    res.status(200).send(group);
  } catch (error) {
    handleControllerError(res, error);
  }
};

export const updateGroup = async (req: AuthRequest, res: Response) => {
  const allowedUpdates = ['name', 'description', 'members'];
  const updates = Object.keys(req.body);
  const isValidOperation = updates.every((update) => allowedUpdates.includes(update));

  if (!isValidOperation) {
    return res.status(400).send({ message: 'Actualización no permitida' });
  }

  try {
    const userId = req.user?.id;

    const group = await Group.findById(req.params.id);
    if (!group) {
      return res.status(404).send({ message: 'Grupo no encontrado' });
    }

    // Solo el creador del grupo tiene permisos para editarlo
    if (group.createdBy.toString() !== userId) {
      return res.status(403).send({ message: 'No tienes permiso para modificar este grupo' });
    }

    // Se guardan también los miembros anteriores: si se les quita del grupo, su puntuación cambia
    const previousMembers = group.members.map((m) => m.toString());

    if (updates.includes('members')) {
      const rawMembers = req.body.members;
      if (!Array.isArray(rawMembers) || rawMembers.some((m) => typeof m !== 'string' || !isValidObjectId(m))) {
        return res.status(400).send({ message: 'Los miembros indicados no son válidos' });
      }

      const nextMembers = [...new Set(rawMembers.map(String))];
      if (!nextMembers.includes(group.createdBy.toString())) {
        return res.status(400).send({ message: 'El creador del grupo no puede ser eliminado de los miembros' });
      }

      const added = nextMembers.filter((id) => !previousMembers.includes(id));
      if (added.length > 0) {
        const existingCount = await User.countDocuments({ _id: { $in: added } });
        if (existingCount !== added.length) {
          return res.status(400).send({ message: 'Uno o más miembros indicados no existen' });
        }
      }

      const removed = previousMembers.filter((id) => !nextMembers.includes(id));
      if (removed.length > 0) {
        const expenses = await Expense.find({ groupId: group._id });
        const payments = await Payment.find({ groupId: group._id });
        const balances = calculateBalances(
          expenses,
          payments.filter((p) => p.status === 'completed')
        );
        const pendingPayments = payments.filter((p) => p.status === 'pending');

        const hasUnsettledMember = removed.some(
          (id) =>
            (balances.get(id) ?? 0) !== 0 ||
            pendingPayments.some((p) => p.payerId.toString() === id || p.receiverId.toString() === id)
        );
        if (hasUnsettledMember) {
          return res.status(409).send({
            message: 'No se puede quitar a un miembro con cuentas o pagos pendientes',
          });
        }
      }

      req.body.members = nextMembers;
    }

    group.set(req.body);
    await group.save();
    await refreshTrustScores([
      ...previousMembers,
      ...group.members.map((m) => m.toString()),
      group.createdBy.toString(),
    ]);

    await group.populate('members', 'name email trustScore');
    await group.populate('createdBy', 'name email trustScore');

    res.status(200).send(group);
  } catch (error) {
    handleControllerError(res, error, { defaultStatus: 400 });
  }
};

export const deleteGroup = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.id;

    const group = await Group.findById(req.params.id);
    if (!group) {
      return res.status(404).send({ message: 'Grupo no encontrado' });
    }

    // Solo el creador del grupo puede eliminarlo
    if (group.createdBy.toString() !== userId) {
      return res.status(403).send({ message: 'Solo el creador puede eliminar este grupo' });
    }

    const expenses = await Expense.find({ groupId: group._id });
    const payments = await Payment.find({ groupId: group._id, status: 'completed' });
    if ([...calculateBalances(expenses, payments).values()].some((cents) => cents !== 0)) {
      return res.status(409).send({ message: 'No se puede eliminar el grupo mientras queden cuentas por saldar' });
    }

    await Expense.deleteMany({ groupId: group._id });
    await Payment.deleteMany({ groupId: group._id });
    await Notification.deleteMany({ groupId: group._id });
    const affectedUsers = [...group.members.map((m) => m.toString()), group.createdBy.toString()];
    await group.deleteOne();
    await refreshTrustScores(affectedUsers);
    res.status(200).send(group);
  } catch (error) {
    handleControllerError(res, error);
  }
};