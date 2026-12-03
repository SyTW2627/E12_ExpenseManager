import type { Response } from 'express';
import { User } from '../models/user.js';
import type { AuthRequest } from '../middlewares/authMiddleware.js';

export const getUsers = async (req: AuthRequest, res: Response) => {
  try {
    const { name, email } = req.query;

    if (!name && !email) {
      return res.status(400).send({
        message: 'Se debe proporcionar al menos un parámetro de búsqueda: ?name=... o ?email=...'
      });
    }

    const userId = req.user?.id;

    const filter: Record<string, unknown> = {
      _id: { $ne: userId }
    };

    if (name) { filter.name = { $regex: name.toString(), $options: 'i' }; }
    if (email) { filter.email = { $regex: email.toString(), $options: 'i' }; }

    const users = await User.find(filter).select('name email trustScore');

    res.status(200).send(users);
  } catch (error) {
    res.status(500).send(error);
  }
};

export const getMe = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    const user = await User.findById(userId).select('-password');
    if (!user) {
      return res.status(404).send({ message: 'Usuario no encontrado' });
    }
    res.status(200).send(user);
  } catch (error) {
    res.status(500).send(error);
  }
};

export const getUserById = async (req: AuthRequest, res: Response) => {
  try {
    const user = await User.findById(req.params.id).select('-password');
    if (!user) {
      return res.status(404).send({ message: 'Usuario no encontrado' });
    }
    res.status(200).send(user);
  } catch (error) {
    res.status(500).send(error);
  }
};

export const updateUser = async (req: AuthRequest, res: Response) => {
  const userId = req.user?.id;

  // Un usuario solo puede modificar su propio perfil
  if (req.params.id !== userId) {
    return res.status(403).send({ message: 'No tienes permiso para modificar el perfil de otro usuario' });
  }

  const allowedUpdates = ['name', 'email'];
  const updates = Object.keys(req.body);
  const isValidOperation = updates.every((update) => allowedUpdates.includes(update));

  if (!isValidOperation) {
    return res.status(400).send({ message: 'Actualización no permitida' });
  }

  try {
    const user = await User.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true
    }).select('-password');

    if (!user) {
      return res.status(404).send({ message: 'Usuario no encontrado' });
    }
    res.status(200).send(user);
  } catch (error) {
    res.status(400).send(error);
  }
};

export const deleteUser = async (req: AuthRequest, res: Response) => {
  const userId = req.user?.id;

  // Un usuario solo puede eliminar su propia cuenta
  if (req.params.id !== userId) {
    return res.status(403).send({ message: 'Solo puedes eliminar tu propia cuenta' });
  }

  try {
    const user = await User.findByIdAndDelete(req.params.id);
    if (!user) {
      return res.status(404).send({ message: 'Usuario no encontrado' });
    }
    res.status(200).send(user);
  } catch (error) {
    res.status(500).send(error);
  }
};

const MIN_PASSWORD_LENGTH = 8; // Mismo mínimo que el registro

export const updatePassword = async (req: AuthRequest, res: Response) => {
  const userId = req.user?.id;

  // Un usuario solo puede cambiar su propia contraseña
  if (req.params.id !== userId) {
    return res.status(403).send({ message: 'No tienes permiso para cambiar la contraseña de otro usuario' });
  }

  const { currentPassword, newPassword } = req.body ?? {};

  if (typeof currentPassword !== 'string' || !currentPassword || typeof newPassword !== 'string' || !newPassword) {
    return res.status(400).send({ message: 'La contraseña actual y la nueva son obligatorias' });
  }

  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    return res.status(400).send({ message: `La nueva contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres` });
  }

  if (newPassword === currentPassword) {
    return res.status(400).send({ message: 'La nueva contraseña debe ser distinta de la actual' });
  }

  try {
    // Se usa save() y no findByIdAndUpdate() para que se ejecute el hook que cifra la contraseña
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).send({ message: 'Usuario no encontrado' });
    }

    if (!(await user.comparePassword(currentPassword))) {
      return res.status(400).send({ message: 'La contraseña actual no es correcta' });
    }

    user.password = newPassword;
    await user.save();

    res.status(200).send({ message: 'Contraseña actualizada correctamente' });
  } catch (error) {
    res.status(500).send(error);
  }
};

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const AVATAR_PATTERN = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

export const updateAvatar = async (req: AuthRequest, res: Response) => {
  const userId = req.user?.id;

  // Un usuario solo puede cambiar su propia foto
  if (req.params.id !== userId) {
    return res.status(403).send({ message: 'No tienes permiso para cambiar la foto de otro usuario' });
  }

  const { avatar } = req.body ?? {};

  // null o cadena vacía elimina la foto
  let avatarValue = '';
  if (avatar !== null && avatar !== '') {
    if (typeof avatar !== 'string') {
      return res.status(400).send({ message: 'La imagen no es válida' });
    }

    const match = AVATAR_PATTERN.exec(avatar);
    if (!match || match[2] === undefined) {
      return res.status(400).send({ message: 'Formato de imagen no válido. Usa PNG, JPEG o WebP.' });
    }

    if (Buffer.from(match[2], 'base64').length > MAX_AVATAR_BYTES) {
      return res.status(413).send({ message: 'La imagen no puede superar los 2 MB' });
    }

    avatarValue = avatar;
  }

  try {
    const user = await User.findByIdAndUpdate(
      userId,
      { avatar: avatarValue },
      { new: true, runValidators: true }
    ).select('-password');

    if (!user) {
      return res.status(404).send({ message: 'Usuario no encontrado' });
    }

    res.status(200).send(user);
  } catch (error) {
    res.status(500).send(error);
  }
};