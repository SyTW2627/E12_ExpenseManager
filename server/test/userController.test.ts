import { describe, it, afterEach, vi } from 'vitest';
import assert from 'node:assert/strict';
import { Types } from 'mongoose';
import { User } from '../src/models/user.js';
import {
  getUsers,
  getMe,
  getUserById,
  updateUser,
  updatePassword,
  updateAvatar,
  deleteUser,
} from '../src/controllers/userController.js';
import { createMockReq, createMockRes } from './helpers/mockExpress.js';

describe('Controlador userController', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const currentUserId = new Types.ObjectId().toString();
  const otherUserId = new Types.ObjectId().toString();

  describe('getUsers', () => {
    it('debe devolver 400 si no se proporciona ni name ni email en la query', async () => {
      const req = createMockReq({ user: { id: currentUserId }, query: {} });
      const res = createMockRes();

      await getUsers(req, res);

      assert.equal(res.statusCode, 400);
      assert.match(res.body.message, /parámetro de búsqueda/);
    });

    it('debe buscar usuarios excluyendo al usuario autenticado y devolver 200', async () => {
      let capturedFilter: any;
      vi.spyOn(User, 'find').mockImplementation(((filter: any) => {
        capturedFilter = filter;
        return {
          select: async () => [{ name: 'Bea', email: 'bea@gmail.com', trustScore: 100 }],
        };
      }) as any);

      const req = createMockReq({
        user: { id: currentUserId },
        query: { name: 'Bea' },
      });
      const res = createMockRes();

      await getUsers(req, res);

      assert.equal(res.statusCode, 200);
      assert.deepEqual(capturedFilter._id, { $ne: currentUserId });
      assert.deepEqual(capturedFilter.name, { $regex: 'Bea', $options: 'i' });
      assert.equal(res.body.length, 1);
    });

    it('debe buscar por email y devolver 200', async () => {
      let capturedFilter: any;
      vi.spyOn(User, 'find').mockImplementation(((filter: any) => {
        capturedFilter = filter;
        return {
          select: async () => [{ name: 'Bea', email: 'bea@gmail.com', trustScore: 100 }],
        };
      }) as any);

      const req = createMockReq({
        user: { id: currentUserId },
        query: { email: 'bea@' },
      });
      const res = createMockRes();

      await getUsers(req, res);

      assert.equal(res.statusCode, 200);
      assert.deepEqual(capturedFilter.email, { $regex: 'bea@', $options: 'i' });
    });

    it('debe devolver 500 si User.find falla', async () => {
      vi.spyOn(User, 'find').mockImplementation((() => {
        throw new Error('DB error');
      }) as any);

      const req = createMockReq({
        user: { id: currentUserId },
        query: { name: 'Bea' },
      });
      const res = createMockRes();

      await getUsers(req, res);

      assert.equal(res.statusCode, 500);
    });
  });

  describe('getMe', () => {
    it('debe devolver 200 con los datos del usuario autenticado', async () => {
      vi.spyOn(User, 'findById').mockImplementation((() => ({
        select: async () => ({ _id: currentUserId, name: 'Álvaro', email: 'alvaro@ull.edu.es', trustScore: 100 }),
      })) as any);

      const req = createMockReq({ user: { id: currentUserId } });
      const res = createMockRes();

      await getMe(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(res.body.name, 'Álvaro');
    });

    it('debe devolver 404 si el usuario no existe', async () => {
      vi.spyOn(User, 'findById').mockImplementation((() => ({
        select: async () => null,
      })) as any);

      const req = createMockReq({ user: { id: currentUserId } });
      const res = createMockRes();

      await getMe(req, res);

      assert.equal(res.statusCode, 404);
    });

    it('debe devolver 500 si findById falla', async () => {
      vi.spyOn(User, 'findById').mockImplementation((() => {
        throw new Error('DB error');
      }) as any);

      const req = createMockReq({ user: { id: currentUserId } });
      const res = createMockRes();

      await getMe(req, res);

      assert.equal(res.statusCode, 500);
    });
  });

  describe('getUserById', () => {
    it('debe devolver 200 con el usuario solicitado', async () => {
      vi.spyOn(User, 'findById').mockImplementation((() => ({
        select: async () => ({ _id: otherUserId, name: 'Carlos', email: 'carlos@gmail.com' }),
      })) as any);

      const req = createMockReq({ params: { id: otherUserId } });
      const res = createMockRes();

      await getUserById(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(res.body.name, 'Carlos');
    });

    it('debe devolver 404 si el usuario solicitado no existe', async () => {
      vi.spyOn(User, 'findById').mockImplementation((() => ({
        select: async () => null,
      })) as any);

      const req = createMockReq({ params: { id: otherUserId } });
      const res = createMockRes();

      await getUserById(req, res);

      assert.equal(res.statusCode, 404);
      assert.deepEqual(res.body, { message: 'Usuario no encontrado' });
    });

    it('debe devolver 500 si findById falla', async () => {
      vi.spyOn(User, 'findById').mockImplementation((() => {
        throw new Error('DB error');
      }) as any);

      const req = createMockReq({ params: { id: otherUserId } });
      const res = createMockRes();

      await getUserById(req, res);

      assert.equal(res.statusCode, 500);
    });
  });

  describe('updateUser', () => {
    it('debe devolver 403 si intenta modificar el perfil de otro usuario', async () => {
      const req = createMockReq({
        user: { id: currentUserId },
        params: { id: otherUserId },
        body: { name: 'Intruso' },
      });
      const res = createMockRes();

      await updateUser(req, res);

      assert.equal(res.statusCode, 403);
      assert.deepEqual(res.body, { message: 'No tienes permiso para modificar el perfil de otro usuario' });
    });

    it('debe devolver 400 si intenta modificar trustScore u otro campo no permitido', async () => {
      const req = createMockReq({
        user: { id: currentUserId },
        params: { id: currentUserId },
        body: { trustScore: 100 },
      });
      const res = createMockRes();

      await updateUser(req, res);

      assert.equal(res.statusCode, 400);
      assert.deepEqual(res.body, { message: 'Actualización no permitida' });
    });

    it('debe actualizar y devolver 200 cuando modifica campos permitidos de su propio perfil', async () => {
      vi.spyOn(User, 'findByIdAndUpdate').mockImplementation((() => ({
        select: async () => ({ _id: currentUserId, name: 'Álvaro Editado', email: 'alvaro@ull.edu.es' }),
      })) as any);

      const req = createMockReq({
        user: { id: currentUserId },
        params: { id: currentUserId },
        body: { name: 'Álvaro Editado' },
      });
      const res = createMockRes();

      await updateUser(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(res.body.name, 'Álvaro Editado');
    });

    it('debe devolver 404 si el usuario a actualizar no existe', async () => {
      vi.spyOn(User, 'findByIdAndUpdate').mockImplementation((() => ({
        select: async () => null,
      })) as any);

      const req = createMockReq({
        user: { id: currentUserId },
        params: { id: currentUserId },
        body: { name: 'Álvaro Editado' },
      });
      const res = createMockRes();

      await updateUser(req, res);

      assert.equal(res.statusCode, 404);
      assert.deepEqual(res.body, { message: 'Usuario no encontrado' });
    });

    it('debe devolver 400 si findByIdAndUpdate lanza un error de validación', async () => {
      vi.spyOn(User, 'findByIdAndUpdate').mockImplementation((() => {
        throw new Error('Validation error');
      }) as any);

      const req = createMockReq({
        user: { id: currentUserId },
        params: { id: currentUserId },
        body: { email: 'invalido' },
      });
      const res = createMockRes();

      await updateUser(req, res);

      assert.equal(res.statusCode, 400);
    });
  });

  describe('updatePassword', () => {
    it('debe devolver 403 si intenta cambiar la contraseña de otro usuario', async () => {
      const req = createMockReq({
        user: { id: currentUserId },
        params: { id: otherUserId },
        body: { currentPassword: 'antigua123', newPassword: 'nueva12345' },
      });
      const res = createMockRes();

      await updatePassword(req, res);

      assert.equal(res.statusCode, 403);
    });

    it('debe devolver 400 si faltan la contraseña actual o la nueva', async () => {
      const req = createMockReq({
        user: { id: currentUserId },
        params: { id: currentUserId },
        body: { newPassword: 'nueva12345' },
      });
      const res = createMockRes();

      await updatePassword(req, res);

      assert.equal(res.statusCode, 400);
    });

    it('debe devolver 400 si la nueva contraseña tiene menos de 8 caracteres', async () => {
      const req = createMockReq({
        user: { id: currentUserId },
        params: { id: currentUserId },
        body: { currentPassword: 'antigua123', newPassword: 'corta' },
      });
      const res = createMockRes();

      await updatePassword(req, res);

      assert.equal(res.statusCode, 400);
      assert.match(res.body.message, /al menos 8 caracteres/);
    });

    it('debe devolver 400 si la nueva contraseña es igual a la actual', async () => {
      const req = createMockReq({
        user: { id: currentUserId },
        params: { id: currentUserId },
        body: { currentPassword: 'mismapass1', newPassword: 'mismapass1' },
      });
      const res = createMockRes();

      await updatePassword(req, res);

      assert.equal(res.statusCode, 400);
    });

    it('debe devolver 400 si la contraseña actual no coincide', async () => {
      const save = vi.fn();
      vi.spyOn(User, 'findById').mockResolvedValue({
        comparePassword: async () => false,
        save,
      } as any);

      const req = createMockReq({
        user: { id: currentUserId },
        params: { id: currentUserId },
        body: { currentPassword: 'incorrecta', newPassword: 'nueva12345' },
      });
      const res = createMockRes();

      await updatePassword(req, res);

      assert.equal(res.statusCode, 400);
      assert.equal(res.body.message, 'La contraseña actual no es correcta');
      assert.equal(save.mock.calls.length, 0);
    });

    it('debe cambiar la contraseña con save() y devolver 200 si la actual es correcta', async () => {
      const user: any = {
        password: 'hash-antiguo',
        comparePassword: async () => true,
        save: vi.fn(async () => user),
      };
      vi.spyOn(User, 'findById').mockResolvedValue(user);

      const req = createMockReq({
        user: { id: currentUserId },
        params: { id: currentUserId },
        body: { currentPassword: 'antigua123', newPassword: 'nueva12345' },
      });
      const res = createMockRes();

      await updatePassword(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(user.password, 'nueva12345');
      assert.equal(user.save.mock.calls.length, 1);
    });

    it('debe devolver 404 si el usuario no existe', async () => {
      vi.spyOn(User, 'findById').mockResolvedValue(null);

      const req = createMockReq({
        user: { id: currentUserId },
        params: { id: currentUserId },
        body: { currentPassword: 'antigua123', newPassword: 'nueva12345' },
      });
      const res = createMockRes();

      await updatePassword(req, res);

      assert.equal(res.statusCode, 404);
    });
  });

  describe('updateAvatar', () => {
    const pngDataUrl = 'data:image/png;base64,iVBORw0KGgo=';

    it('debe devolver 403 si intenta cambiar la foto de otro usuario', async () => {
      const req = createMockReq({
        user: { id: currentUserId },
        params: { id: otherUserId },
        body: { avatar: pngDataUrl },
      });
      const res = createMockRes();

      await updateAvatar(req, res);

      assert.equal(res.statusCode, 403);
    });

    it('debe devolver 400 si el formato no es una imagen PNG, JPEG o WebP', async () => {
      const req = createMockReq({
        user: { id: currentUserId },
        params: { id: currentUserId },
        body: { avatar: 'data:image/gif;base64,R0lGODlh' },
      });
      const res = createMockRes();

      await updateAvatar(req, res);

      assert.equal(res.statusCode, 400);
    });

    it('debe devolver 400 si el avatar no es una cadena', async () => {
      const req = createMockReq({
        user: { id: currentUserId },
        params: { id: currentUserId },
        body: { avatar: 123 },
      });
      const res = createMockRes();

      await updateAvatar(req, res);

      assert.equal(res.statusCode, 400);
    });

    it('debe devolver 413 si la imagen supera los 2 MB', async () => {
      const bigBase64 = Buffer.alloc(2 * 1024 * 1024 + 1).toString('base64');
      const req = createMockReq({
        user: { id: currentUserId },
        params: { id: currentUserId },
        body: { avatar: `data:image/jpeg;base64,${bigBase64}` },
      });
      const res = createMockRes();

      await updateAvatar(req, res);

      assert.equal(res.statusCode, 413);
    });

    it('debe guardar la foto y devolver 200', async () => {
      let capturedUpdate: any;
      vi.spyOn(User, 'findByIdAndUpdate').mockImplementation(((_id: any, update: any) => {
        capturedUpdate = update;
        return {
          select: async () => ({ _id: currentUserId, name: 'Álvaro', avatar: pngDataUrl }),
        };
      }) as any);

      const req = createMockReq({
        user: { id: currentUserId },
        params: { id: currentUserId },
        body: { avatar: pngDataUrl },
      });
      const res = createMockRes();

      await updateAvatar(req, res);

      assert.equal(res.statusCode, 200);
      assert.deepEqual(capturedUpdate, { avatar: pngDataUrl });
      assert.equal(res.body.avatar, pngDataUrl);
    });

    it('debe eliminar la foto si se envía null', async () => {
      let capturedUpdate: any;
      vi.spyOn(User, 'findByIdAndUpdate').mockImplementation(((_id: any, update: any) => {
        capturedUpdate = update;
        return { select: async () => ({ _id: currentUserId, avatar: '' }) };
      }) as any);

      const req = createMockReq({
        user: { id: currentUserId },
        params: { id: currentUserId },
        body: { avatar: null },
      });
      const res = createMockRes();

      await updateAvatar(req, res);

      assert.equal(res.statusCode, 200);
      assert.deepEqual(capturedUpdate, { avatar: '' });
    });

    it('debe devolver 404 si el usuario no existe', async () => {
      vi.spyOn(User, 'findByIdAndUpdate').mockImplementation((() => ({
        select: async () => null,
      })) as any);

      const req = createMockReq({
        user: { id: currentUserId },
        params: { id: currentUserId },
        body: { avatar: pngDataUrl },
      });
      const res = createMockRes();

      await updateAvatar(req, res);

      assert.equal(res.statusCode, 404);
    });
  });

  describe('deleteUser', () => {
    it('debe devolver 403 si intenta eliminar la cuenta de otro usuario', async () => {
      const req = createMockReq({
        user: { id: currentUserId },
        params: { id: otherUserId },
      });
      const res = createMockRes();

      await deleteUser(req, res);

      assert.equal(res.statusCode, 403);
      assert.deepEqual(res.body, { message: 'Solo puedes eliminar tu propia cuenta' });
    });

    it('debe eliminar la propia cuenta y devolver 200', async () => {
      vi.spyOn(User, 'findByIdAndDelete').mockImplementation((async () => ({
        _id: currentUserId,
        name: 'Álvaro',
      })) as any);

      const req = createMockReq({
        user: { id: currentUserId },
        params: { id: currentUserId },
      });
      const res = createMockRes();

      await deleteUser(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(res.body._id, currentUserId);
    });

    it('debe devolver 404 si el usuario a eliminar no existe', async () => {
      vi.spyOn(User, 'findByIdAndDelete').mockImplementation((async () => null) as any);

      const req = createMockReq({
        user: { id: currentUserId },
        params: { id: currentUserId },
      });
      const res = createMockRes();

      await deleteUser(req, res);

      assert.equal(res.statusCode, 404);
      assert.deepEqual(res.body, { message: 'Usuario no encontrado' });
    });

    it('debe devolver 500 si findByIdAndDelete falla', async () => {
      vi.spyOn(User, 'findByIdAndDelete').mockImplementation((async () => {
        throw new Error('DB error');
      }) as any);

      const req = createMockReq({
        user: { id: currentUserId },
        params: { id: currentUserId },
      });
      const res = createMockRes();

      await deleteUser(req, res);

      assert.equal(res.statusCode, 500);
    });
  });
});
