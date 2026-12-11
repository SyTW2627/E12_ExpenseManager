import { describe, it, beforeEach, afterEach, vi } from 'vitest';
import assert from 'node:assert/strict';
import { Types } from 'mongoose';

// El recálculo de la confianza se prueba aparte (trustScore.test.ts): aquí no se consulta la base de datos
vi.mock('../src/utils/trustScore.js', () => ({ refreshTrustScores: vi.fn(async () => {}) }));

import { Group } from '../src/models/group.js';
import { Expense } from '../src/models/expense.js';
import { Payment } from '../src/models/payment.js';
import { Notification } from '../src/models/notification.js';
import {
  createGroup,
  joinGroup,
  getGroups,
  getGroupById,
  updateGroup,
  deleteGroup,
} from '../src/controllers/groupController.js';
import { createMockReq, createMockRes } from './helpers/mockExpress.js';

describe('Controlador groupController', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const creatorId = new Types.ObjectId().toString();
  const memberId = new Types.ObjectId().toString();
  const outsiderId = new Types.ObjectId().toString();

  describe('createGroup', () => {
    it('debe crear un grupo, asignar createdBy desde el token e incluir al creador en members', async () => {
      vi.spyOn(Group.prototype, 'save').mockImplementation((async function (this: any) {
        this.inviteCode = 'ABC123';
        return this;
      }) as any);
      vi.spyOn(Group.prototype, 'populate').mockImplementation((async function (this: any) {
        return this;
      }) as any);

      const req = createMockReq({
        user: { id: creatorId },
        body: { name: 'Viaje a Lisboa', description: 'Escapada' },
      });
      const res = createMockRes();

      await createGroup(req, res);

      assert.equal(res.statusCode, 201);
      assert.equal(res.body.name, 'Viaje a Lisboa');
      assert.equal(res.body.createdBy.toString(), creatorId);
      assert.ok(res.body.members.some((m: any) => m.toString() === creatorId));
    });

    it('no debe duplicar createdBy en members si ya venía incluido en el body', async () => {
      vi.spyOn(Group.prototype, 'save').mockImplementation((async function (this: any) {
        return this;
      }) as any);
      vi.spyOn(Group.prototype, 'populate').mockImplementation((async function (this: any) {
        return this;
      }) as any);

      const req = createMockReq({
        user: { id: creatorId },
        body: { name: 'Piso', members: [creatorId, memberId] },
      });
      const res = createMockRes();

      await createGroup(req, res);

      assert.equal(res.statusCode, 201);
      assert.equal(res.body.members.length, 2);
    });

    it('debe devolver 400 si falla el guardado del grupo', async () => {
      vi.spyOn(Group.prototype, 'save').mockImplementation((async () => {
        throw new Error('Validation failed');
      }) as any);

      const req = createMockReq({
        user: { id: creatorId },
        body: { description: 'Sin nombre' },
      });
      const res = createMockRes();

      await createGroup(req, res);

      assert.equal(res.statusCode, 400);
    });
  });

  describe('joinGroup', () => {
    it('debe devolver 400 si no se envía inviteCode', async () => {
      const req = createMockReq({ user: { id: memberId }, body: {} });
      const res = createMockRes();

      await joinGroup(req, res);

      assert.equal(res.statusCode, 400);
      assert.deepEqual(res.body, { message: 'El código de invitación es obligatorio' });
    });

    it('debe devolver 404 si el código de invitación no corresponde a ningún grupo', async () => {
      vi.spyOn(Group, 'findOne').mockImplementation((async () => null) as any);

      const req = createMockReq({ user: { id: memberId }, body: { inviteCode: 'NOEXST' } });
      const res = createMockRes();

      await joinGroup(req, res);

      assert.equal(res.statusCode, 404);
    });

    it('debe devolver 400 si el usuario ya es miembro del grupo', async () => {
      vi.spyOn(Group, 'findOne').mockImplementation((async () => ({
        members: [new Types.ObjectId(memberId)],
      })) as any);

      const req = createMockReq({ user: { id: memberId }, body: { inviteCode: 'LISBOA' } });
      const res = createMockRes();

      await joinGroup(req, res);

      assert.equal(res.statusCode, 400);
      assert.deepEqual(res.body, { message: 'Ya eres miembro de este grupo' });
    });

    it('debe añadir al usuario a members y devolver 200', async () => {
      const mockGroup: any = {
        name: 'Viaje a Lisboa',
        members: [new Types.ObjectId(creatorId)],
        save: async function () {
          return this;
        },
        populate: async function () {
          return this;
        },
      };
      vi.spyOn(Group, 'findOne').mockImplementation((async () => mockGroup) as any);

      const req = createMockReq({ user: { id: memberId }, body: { inviteCode: 'lisboa' } });
      const res = createMockRes();

      await joinGroup(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(res.body.message, 'Te has unido al grupo correctamente');
      assert.equal(mockGroup.members.length, 2);
    });

    it('debe devolver 500 si Group.findOne lanza un error', async () => {
      vi.spyOn(Group, 'findOne').mockImplementation((async () => {
        throw new Error('DB error');
      }) as any);

      const req = createMockReq({ user: { id: memberId }, body: { inviteCode: 'LISBOA' } });
      const res = createMockRes();

      await joinGroup(req, res);

      assert.equal(res.statusCode, 500);
    });
  });

  describe('getGroups', () => {
    it('debe devolver 401 si no hay usuario autenticado', async () => {
      const req = createMockReq();
      const res = createMockRes();

      await getGroups(req, res);

      assert.equal(res.statusCode, 401);
    });

    it('debe devolver 200 con los grupos del usuario', async () => {
      vi.spyOn(Group, 'find').mockImplementation((() => ({
        populate: () => ({
          populate: async () => [{ name: 'Piso compartido' }],
        }),
      })) as any);

      const req = createMockReq({ user: { id: creatorId } });
      const res = createMockRes();

      await getGroups(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(res.body.length, 1);
    });

    it('debe incluir la puntuación de confianza de los miembros y del creador', async () => {
      const populated: [string, string][] = [];
      const query = {
        populate(path: string, fields: string) {
          populated.push([path, fields]);
          return populated.length < 2 ? query : Promise.resolve([]);
        },
      };
      vi.spyOn(Group, 'find').mockImplementation((() => query) as any);

      await getGroups(createMockReq({ user: { id: creatorId } }), createMockRes());

      assert.deepEqual(populated, [
        ['members', 'name email trustScore'],
        ['createdBy', 'name email trustScore'],
      ]);
    });

    it('debe devolver 500 si Group.find falla', async () => {
      vi.spyOn(Group, 'find').mockImplementation((() => {
        throw new Error('DB error');
      }) as any);

      const req = createMockReq({ user: { id: creatorId } });
      const res = createMockRes();

      await getGroups(req, res);

      assert.equal(res.statusCode, 500);
    });
  });

  describe('getGroupById', () => {
    it('debe devolver 404 si el grupo no existe', async () => {
      vi.spyOn(Group, 'findById').mockImplementation((() => ({
        populate: () => ({
          populate: async () => null,
        }),
      })) as any);

      const req = createMockReq({
        user: { id: creatorId },
        params: { id: new Types.ObjectId().toString() },
      });
      const res = createMockRes();

      await getGroupById(req, res);

      assert.equal(res.statusCode, 404);
      assert.deepEqual(res.body, { message: 'Grupo no encontrado' });
    });

    it('debe devolver 403 si el usuario no es miembro ni creador del grupo', async () => {
      vi.spyOn(Group, 'findById').mockImplementation((() => ({
        populate: () => ({
          populate: async () => ({
            name: 'Grupo Privado',
            createdBy: { _id: new Types.ObjectId(creatorId) },
            members: [{ _id: new Types.ObjectId(creatorId) }],
          }),
        }),
      })) as any);

      const req = createMockReq({
        user: { id: outsiderId },
        params: { id: new Types.ObjectId().toString() },
      });
      const res = createMockRes();

      await getGroupById(req, res);

      assert.equal(res.statusCode, 403);
    });

    it('debe devolver 200 si el usuario es miembro del grupo (poblado o como ObjectId)', async () => {
      vi.spyOn(Group, 'findById').mockImplementation((() => ({
        populate: () => ({
          populate: async () => ({
            name: 'Grupo Compartido',
            createdBy: { _id: new Types.ObjectId(creatorId) },
            members: [new Types.ObjectId(memberId)],
          }),
        }),
      })) as any);

      const req = createMockReq({
        user: { id: memberId },
        params: { id: new Types.ObjectId().toString() },
      });
      const res = createMockRes();

      await getGroupById(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(res.body.name, 'Grupo Compartido');
    });

    it('debe devolver 200 si el usuario es el creador aunque no figure en members', async () => {
      vi.spyOn(Group, 'findById').mockImplementation((() => ({
        populate: () => ({
          populate: async () => ({
            name: 'Grupo del Creador',
            createdBy: { _id: new Types.ObjectId(creatorId) },
            members: [{ _id: new Types.ObjectId(memberId) }],
          }),
        }),
      })) as any);

      const req = createMockReq({
        user: { id: creatorId },
        params: { id: new Types.ObjectId().toString() },
      });
      const res = createMockRes();

      await getGroupById(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(res.body.name, 'Grupo del Creador');
    });

    it('debe devolver 500 si Group.findById falla', async () => {
      vi.spyOn(Group, 'findById').mockImplementation((() => {
        throw new Error('DB error');
      }) as any);

      const req = createMockReq({
        user: { id: creatorId },
        params: { id: new Types.ObjectId().toString() },
      });
      const res = createMockRes();

      await getGroupById(req, res);

      assert.equal(res.statusCode, 500);
    });
  });

  describe('updateGroup y deleteGroup', () => {
    beforeEach(() => {
      vi.spyOn(Expense, 'find').mockResolvedValue([]);
      vi.spyOn(Payment, 'find').mockResolvedValue([]);
    });

    it('updateGroup debe devolver 400 si se intenta actualizar un campo no permitido', async () => {
      const req = createMockReq({
        user: { id: creatorId },
        params: { id: new Types.ObjectId().toString() },
        body: { inviteCode: 'HACKED' },
      });
      const res = createMockRes();

      await updateGroup(req, res);

      assert.equal(res.statusCode, 400);
      assert.deepEqual(res.body, { message: 'Actualización no permitida' });
    });

    it('updateGroup debe devolver 404 si el grupo no existe', async () => {
      vi.spyOn(Group, 'findById').mockImplementation((async () => null) as any);

      const req = createMockReq({
        user: { id: creatorId },
        params: { id: new Types.ObjectId().toString() },
        body: { name: 'Nuevo Nombre' },
      });
      const res = createMockRes();

      await updateGroup(req, res);

      assert.equal(res.statusCode, 404);
      assert.deepEqual(res.body, { message: 'Grupo no encontrado' });
    });

    it('updateGroup debe devolver 403 si quien intenta editar no es el creador', async () => {
      vi.spyOn(Group, 'findById').mockImplementation((async () => ({
        createdBy: new Types.ObjectId(creatorId),
        members: [new Types.ObjectId(creatorId)],
      })) as any);

      const req = createMockReq({
        user: { id: memberId },
        params: { id: new Types.ObjectId().toString() },
        body: { name: 'Nuevo Nombre' },
      });
      const res = createMockRes();

      await updateGroup(req, res);

      assert.equal(res.statusCode, 403);
    });

    it('updateGroup debe actualizar y devolver 200 cuando lo solicita su creador', async () => {
      const mockGroup: any = {
        name: 'Viejo',
        createdBy: new Types.ObjectId(creatorId),
        members: [new Types.ObjectId(creatorId)],
        set(updates: any) {
          Object.assign(this, updates);
        },
        save: async function () {
          return this;
        },
        populate: async function () {
          return this;
        },
      };
      vi.spyOn(Group, 'findById').mockImplementation((async () => mockGroup) as any);

      const req = createMockReq({
        user: { id: creatorId },
        params: { id: new Types.ObjectId().toString() },
        body: { name: 'Actualizado', description: 'Nueva desc' },
      });
      const res = createMockRes();

      await updateGroup(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(mockGroup.name, 'Actualizado');
    });

    it('updateGroup debe devolver 400 si save lanza un error', async () => {
      const mockGroup: any = {
        createdBy: new Types.ObjectId(creatorId),
        members: [new Types.ObjectId(creatorId)],
        set() {},
        save: async () => {
          throw new Error('Validation error');
        },
      };
      vi.spyOn(Group, 'findById').mockImplementation((async () => mockGroup) as any);

      const req = createMockReq({
        user: { id: creatorId },
        params: { id: new Types.ObjectId().toString() },
        body: { name: '' },
      });
      const res = createMockRes();

      await updateGroup(req, res);

      assert.equal(res.statusCode, 400);
    });

    it('deleteGroup debe devolver 404 si el grupo no existe', async () => {
      vi.spyOn(Group, 'findById').mockImplementation((async () => null) as any);

      const req = createMockReq({
        user: { id: creatorId },
        params: { id: new Types.ObjectId().toString() },
      });
      const res = createMockRes();

      await deleteGroup(req, res);

      assert.equal(res.statusCode, 404);
      assert.deepEqual(res.body, { message: 'Grupo no encontrado' });
    });

    it('deleteGroup debe devolver 403 si quien intenta eliminar no es el creador', async () => {
      vi.spyOn(Group, 'findById').mockImplementation((async () => ({
        createdBy: new Types.ObjectId(creatorId),
        members: [new Types.ObjectId(creatorId)],
      })) as any);

      const req = createMockReq({
        user: { id: memberId },
        params: { id: new Types.ObjectId().toString() },
      });
      const res = createMockRes();

      await deleteGroup(req, res);

      assert.equal(res.statusCode, 403);
      assert.deepEqual(res.body, { message: 'Solo el creador puede eliminar este grupo' });
    });

    it('deleteGroup debe eliminar el grupo con sus gastos, pagos y notificaciones cuando lo solicita su creador', async () => {
      let deleted = false;
      const groupId = new Types.ObjectId();
      const cascades = [Expense, Payment, Notification].map((m) =>
        vi.spyOn(m as any, 'deleteMany').mockImplementation((async () => ({ deletedCount: 1 })) as any)
      );
      vi.spyOn(Group, 'findById').mockImplementation((async () => ({
        _id: groupId,
        name: 'Viaje a borrar',
        createdBy: new Types.ObjectId(creatorId),
        members: [new Types.ObjectId(creatorId)],
        deleteOne: async () => {
          deleted = true;
        },
      })) as any);

      const req = createMockReq({
        user: { id: creatorId },
        params: { id: new Types.ObjectId().toString() },
      });
      const res = createMockRes();

      await deleteGroup(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(deleted, true);
      cascades.forEach((spy) => assert.deepEqual(spy.mock.calls, [[{ groupId }]]));
    });

    it('deleteGroup debe devolver 409 mientras queden cuentas por saldar y 200 cuando estén saldadas', async () => {
      const groupId = new Types.ObjectId();
      const expense: any = { payerId: creatorId, amount: 20, participants: [{ userId: memberId, share: 100 }] };
      const deletes = [Expense, Payment, Notification].map((m) =>
        vi.spyOn(m as any, 'deleteMany').mockImplementation((async () => ({})) as any)
      );
      const deleteOne = vi.fn();
      vi.spyOn(Group, 'findById').mockImplementation((async () => ({
        _id: groupId,
        createdBy: new Types.ObjectId(creatorId),
        members: [new Types.ObjectId(creatorId)],
        deleteOne,
      })) as any);
      vi.spyOn(Expense, 'find').mockResolvedValue([expense]);
      const payments = vi.spyOn(Payment, 'find');

      for (const [paid, status] of [[0, 409], [19.99, 409], [20, 200]] as const) {
        payments.mockResolvedValue(paid ? [{ payerId: memberId, receiverId: creatorId, amount: paid } as any] : []);
        const res = createMockRes();
        await deleteGroup(createMockReq({ user: { id: creatorId }, params: { id: groupId.toString() } }), res);

        assert.equal(res.statusCode, status);
        if (status === 409) {
          assert.deepEqual(res.body, { message: 'No se puede eliminar el grupo mientras queden cuentas por saldar' });
        }
        [...deletes, deleteOne].forEach((spy) => assert.equal(spy.mock.calls.length, status === 200 ? 1 : 0));
      }
      assert.deepEqual(payments.mock.calls[0], [{ groupId, status: 'completed' }]);
    });

    it('deleteGroup no debe eliminar el grupo si falla el borrado de sus gastos', async () => {
      let deleted = false;
      vi.spyOn(Expense, 'deleteMany').mockImplementation((async () => {
        throw new Error('DB error');
      }) as any);
      vi.spyOn(Group, 'findById').mockImplementation((async () => ({
        createdBy: new Types.ObjectId(creatorId),
        members: [new Types.ObjectId(creatorId)],
        deleteOne: async () => {
          deleted = true;
        },
      })) as any);

      const req = createMockReq({
        user: { id: creatorId },
        params: { id: new Types.ObjectId().toString() },
      });
      const res = createMockRes();

      await deleteGroup(req, res);

      assert.equal(res.statusCode, 500);
      assert.equal(deleted, false);
    });

    it('deleteGroup debe devolver 500 si Group.findById falla', async () => {
      vi.spyOn(Group, 'findById').mockImplementation((async () => {
        throw new Error('DB error');
      }) as any);

      const req = createMockReq({
        user: { id: creatorId },
        params: { id: new Types.ObjectId().toString() },
      });
      const res = createMockRes();

      await deleteGroup(req, res);

      assert.equal(res.statusCode, 500);
    });
  });
});
