import type { Response } from 'express';
import { Group } from '../models/group.js';
import { Expense } from '../models/expense.js';
import { Payment } from '../models/payment.js';
import { Notification } from '../models/notification.js';
import { calculateBalances } from '../utils/simplifyDebts.js';
import { refreshTrustScores } from '../utils/trustScore.js';
import type { AuthRequest } from '../middlewares/authMiddleware.js';

export const createGroup = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.id;

    // Se guardan los miembros que vienen en el body de la petición
    const members: string[] = Array.isArray(req.body.members) ? req.body.members : [];

    if (userId && !members.includes(userId)) {
      members.push(userId);
    }

    // Se le añaden los campos
    const group = new Group({
      ...req.body,
      createdBy: userId,
      members: members
    });

    await group.save();
    await refreshTrustScores(members);
    await group.populate('members', 'name email trustScore');
    await group.populate('createdBy', 'name email trustScore');

    res.status(201).send(group);
  } catch (error) {
    res.status(400).send(error);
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
    res.status(500).send(error);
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
    res.status(500).send(error);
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
    const isMember = group.members.some((m: any) => m._id?.toString() === userId || m.toString() === userId);
    const isCreator = group.createdBy._id.toString() === userId;

    if (!isMember && !isCreator) {
      return res.status(403).send({ message: 'No tienes permiso para ver este grupo' });
    }

    res.status(200).send(group);
  } catch (error) {
    res.status(500).send(error);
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
    res.status(400).send(error);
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
    res.status(500).send(error);
  }
};