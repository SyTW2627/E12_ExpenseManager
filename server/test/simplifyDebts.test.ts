import { describe, it, beforeEach, afterEach, vi } from 'vitest';
import assert from 'node:assert/strict';
import { Types } from 'mongoose';

// El recálculo de la confianza se prueba aparte (trustScore.test.ts): aquí no se consulta la base de datos
vi.mock('../src/utils/trustScore.js', () => ({ refreshTrustScores: vi.fn(async () => {}) }));

import { Expense } from '../src/models/expense.js';
import { Group } from '../src/models/group.js';
import { Payment } from '../src/models/payment.js';
import { User } from '../src/models/user.js';
import { calculateBalances, planSettles, simplifyDebts, subtractPayment } from '../src/utils/simplifyDebts.js';
import { getSimplifiedExpenses } from '../src/controllers/expenseController.js';
import { updatePayment } from '../src/controllers/paymentController.js';
import { Notification } from '../src/models/notification.js';
import { createMockReq, createMockRes } from './helpers/mockExpress.js';

const sumBalances = (balances: Map<string, number>) => [...balances.values()].reduce((a, b) => a + b, 0);

describe('Utilidad simplifyDebts', () => {
  const A = 'a', B = 'b', C = 'c';

  it('calcula saldos en reparto equitativo y la suma total es 0 aunque los shares sean 33.33', () => {
    const balances = calculateBalances([
      { payerId: A, amount: 100, participants: [{ userId: A, share: 33.33 }, { userId: B, share: 33.33 }, { userId: C, share: 33.33 }] },
    ]);

    assert.equal(sumBalances(balances), 0);
    assert.equal(balances.get(A), 6666);
    // B y C deben 33.33 o 33.34 cada uno
    assert.ok([-3333, -3334].includes(balances.get(B)!));
    assert.ok([-3333, -3334].includes(balances.get(C)!));
  });

  it('respeta los porcentajes en modo percentage', () => {
    const balances = calculateBalances([
      { payerId: A, amount: 200, participants: [{ userId: A, share: 50 }, { userId: B, share: 30 }, { userId: C, share: 20 }] },
    ]);

    assert.equal(balances.get(A), 10000);
    assert.equal(balances.get(B), -6000);
    assert.equal(balances.get(C), -4000);
  });

  it('reduce las deudas en cadena a una sola transferencia', () => {
    // A paga por B, B paga por C, C paga por A (en cadena) con importes distintos
    const balances = calculateBalances([
      { payerId: A, amount: 30, participants: [{ userId: B, share: 100 }] },
      { payerId: B, amount: 30, participants: [{ userId: C, share: 100 }] },
    ]);

    const transactions = simplifyDebts(balances);
    assert.deepEqual(transactions, [{ from: C, to: A, amount: 30 }]);
  });

  it('descuenta los pagos completados del saldo', () => {
    const balances = calculateBalances(
      [{ payerId: A, amount: 50, participants: [{ userId: B, share: 100 }] }],
      [{ payerId: B, receiverId: A, amount: 20 }],
    );

    assert.deepEqual(simplifyDebts(balances), [{ from: B, to: A, amount: 30 }]);
  });

  it('no genera transferencias si todo está saldado e incluye miembros sin gastos', () => {
    const balances = calculateBalances(
      [{ payerId: A, amount: 10, participants: [{ userId: B, share: 100 }] }],
      [{ payerId: B, receiverId: A, amount: 10 }],
      [A, B, C],
    );

    assert.equal(balances.get(C), 0);
    assert.deepEqual(simplifyDebts(balances), []);
  });

  it('genera como máximo n-1 transferencias y salda todas las deudas', () => {
    const users = ['u1', 'u2', 'u3', 'u4', 'u5'];
    const all = users.map((u) => ({ userId: u, share: 20 }));
    const balances = calculateBalances([
      { payerId: 'u1', amount: 123.45, participants: all },
      { payerId: 'u2', amount: 67.89, participants: all },
      { payerId: 'u3', amount: 10, participants: [{ userId: 'u4', share: 60 }, { userId: 'u5', share: 40 }] },
    ]);

    const transactions = simplifyDebts(balances);
    assert.ok(transactions.length <= users.length - 1);

    // Aplicar las transferencias debe dejar todos los saldos a 0
    const after = new Map(balances);
    for (const t of transactions) {
      after.set(t.from, after.get(t.from)! + Math.round(t.amount * 100));
      after.set(t.to, after.get(t.to)! - Math.round(t.amount * 100));
    }
    assert.ok([...after.values()].every((v) => v === 0));
  });

  it('ignora gastos sin participantes, con share total <= 0 o participants undefined', () => {
    const balances = calculateBalances([
      { payerId: A, amount: 50, participants: [] },
      { payerId: B, amount: 40, participants: [{ userId: A, share: 0 }, { userId: B, share: 0 }] },
      { payerId: C, amount: 30, participants: undefined as any },
    ]);

    assert.equal(balances.size, 0);
    assert.deepEqual(simplifyDebts(balances), []);
  });

  it('resuelve correctamente casos con un deudor y varios acreedores o viceversa', () => {
    // C debe 30 a A y 30 a B (un deudor, varios acreedores: debtor.cents > creditor.cents)
    const manyCreditors = calculateBalances([
      { payerId: A, amount: 30, participants: [{ userId: C, share: 100 }] },
      { payerId: B, amount: 30, participants: [{ userId: C, share: 100 }] },
    ]);
    assert.deepEqual(simplifyDebts(manyCreditors), [
      { from: C, to: A, amount: 30 },
      { from: C, to: B, amount: 30 },
    ]);

    // A paga 90 entre A, B y C (un acreedor, varios deudores: creditor.cents > debtor.cents)
    const manyDebtors = calculateBalances([
      { payerId: A, amount: 90, participants: [{ userId: A, share: 1 }, { userId: B, share: 1 }, { userId: C, share: 1 }] },
    ]);
    assert.deepEqual(simplifyDebts(manyDebtors), [
      { from: B, to: A, amount: 30 },
      { from: C, to: A, amount: 30 },
    ]);
  });
});

describe('Controlador getSimplifiedExpenses', () => {
  beforeEach(() => {
    vi.spyOn(Group, 'updateOne').mockResolvedValue({} as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const groupId = new Types.ObjectId().toString();
  const userA = new Types.ObjectId().toString();
  const userB = new Types.ObjectId().toString();
  const outsider = new Types.ObjectId().toString();

  const mockGroup = {
    _id: new Types.ObjectId(groupId),
    createdBy: new Types.ObjectId(userA),
    members: [new Types.ObjectId(userA), new Types.ObjectId(userB)],
  };

  it('debe devolver 400 si el groupId no es válido', async () => {
    const req = createMockReq({ user: { id: userA }, params: { groupId: 'no-valido' } });
    const res = createMockRes();

    await getSimplifiedExpenses(req, res);

    assert.equal(res.statusCode, 400);
  });

  it('debe devolver 404 si el grupo no existe', async () => {
    vi.spyOn(Group, 'findById').mockImplementation((async () => null) as any);
    const req = createMockReq({ user: { id: userA }, params: { groupId } });
    const res = createMockRes();

    await getSimplifiedExpenses(req, res);

    assert.equal(res.statusCode, 404);
  });

  it('debe devolver 403 si el usuario no pertenece al grupo', async () => {
    vi.spyOn(Group, 'findById').mockImplementation((async () => mockGroup) as any);
    const req = createMockReq({ user: { id: outsider }, params: { groupId } });
    const res = createMockRes();

    await getSimplifiedExpenses(req, res);

    assert.equal(res.statusCode, 403);
  });

  it('debe devolver saldos y transferencias simplificadas del grupo', async () => {
    vi.spyOn(Group, 'findById').mockImplementation((async () => mockGroup) as any);
    vi.spyOn(Expense, 'find').mockImplementation((async () => [
      {
        payerId: new Types.ObjectId(userA),
        amount: 60,
        participants: [
          { userId: new Types.ObjectId(userA), share: 50 },
          { userId: new Types.ObjectId(userB), share: 50 },
        ],
      },
    ]) as any);
    vi.spyOn(Payment, 'find').mockImplementation((async () => [
      { payerId: new Types.ObjectId(userB), receiverId: new Types.ObjectId(userA), amount: 10 },
    ]) as any);
    vi.spyOn(User, 'find').mockImplementation((async () => [
      { _id: new Types.ObjectId(userA), name: 'Ana', email: 'ana@test.com' },
      { _id: new Types.ObjectId(userB), name: 'Beto', email: 'beto@test.com' },
    ]) as any);

    const req = createMockReq({ user: { id: userB }, params: { groupId } });
    const res = createMockRes();

    await getSimplifiedExpenses(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.groupId, groupId);
    assert.deepEqual(res.body.balances, [
      { user: { _id: userA, name: 'Ana', email: 'ana@test.com' }, balance: 20 },
      { user: { _id: userB, name: 'Beto', email: 'beto@test.com' }, balance: -20 },
    ]);
    assert.deepEqual(res.body.transactions, [
      {
        from: { _id: userB, name: 'Beto', email: 'beto@test.com' },
        to: { _id: userA, name: 'Ana', email: 'ana@test.com' },
        amount: 20,
      },
    ]);
  });

  it('permite acceso al creador aunque no esté en members y tolera usuarios no encontrados', async () => {
    vi.spyOn(Group, 'findById').mockImplementation((async () => ({
      _id: new Types.ObjectId(groupId),
      createdBy: new Types.ObjectId(userA),
      members: [new Types.ObjectId(userB)],
    })) as any);
    vi.spyOn(Expense, 'find').mockImplementation((async () => []) as any);
    vi.spyOn(Payment, 'find').mockImplementation((async () => []) as any);
    vi.spyOn(User, 'find').mockImplementation((async () => [
      { _id: new Types.ObjectId(userA), name: 'Ana', email: 'ana@test.com' },
    ]) as any);

    const req = createMockReq({ user: { id: userA }, params: { groupId } });
    const res = createMockRes();

    await getSimplifiedExpenses(req, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.balances, [
      { user: { _id: userB, name: undefined, email: undefined }, balance: 0 },
      { user: { _id: userA, name: 'Ana', email: 'ana@test.com' }, balance: 0 },
    ]);
  });

  it('debe devolver 500 si ocurre un error inesperado', async () => {
    vi.spyOn(Group, 'findById').mockImplementation((async () => {
      throw new Error('DB error');
    }) as any);

    const req = createMockReq({ user: { id: userA }, params: { groupId } });
    const res = createMockRes();

    await getSimplifiedExpenses(req, res);

    assert.equal(res.statusCode, 500);
  });
});

describe('Plan de pagos del grupo', () => {
  const [a, b, c, d, e] = Array.from({ length: 5 }, () => new Types.ObjectId().toString()) as [string, string, string, string, string];
  const groupId = new Types.ObjectId();
  const owes = (from: string, to: string, amount: number) => ({ payerId: to, amount, participants: [{ userId: from, share: 100 }] });
  const paid = (from: string, to: string, amount: number) => ({ payerId: from, receiverId: to, amount });
  const line = (from: string, to: string, amount: number) => ({ from, to, amount });
  const plan = [line(a, c, 11), line(b, d, 8), line(b, e, 3.5), line(a, e, 1)];

  let expenses: any[];
  let payments: any[];
  let group: any;
  let saves: number;

  beforeEach(() => {
    expenses = [owes(a, c, 11), owes(a, e, 1), owes(b, d, 8), owes(b, e, 3.5)];
    payments = [];
    saves = 0;
    group = { _id: groupId, createdBy: a, members: [a, b, c, d, e] };
    vi.spyOn(Group, 'findById').mockImplementation((async () => group) as any);
    vi.spyOn(Group, 'updateOne').mockImplementation((async (_filter: any, update: any) => {
      saves += 1;
      group.settlement = update.$set.settlement.map((t: any) => ({
        from: new Types.ObjectId(t.from), to: new Types.ObjectId(t.to), amount: t.amount,
      }));
    }) as any);
    vi.spyOn(Expense, 'find').mockImplementation((async () => expenses) as any);
    vi.spyOn(Payment, 'find').mockImplementation((async () => payments) as any);
    vi.spyOn(User, 'find').mockImplementation((async () => []) as any);
    vi.spyOn(Notification, 'create').mockResolvedValue({} as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const view = async () => {
    const res = createMockRes();
    await getSimplifiedExpenses(createMockReq({ user: { id: a }, params: { groupId: groupId.toString() } }), res);
    assert.equal(res.statusCode, 200);
    return res.body.transactions.map((t: any) => line(t.from._id, t.to._id, t.amount));
  };

  const confirm = async (from: string, to: string, amount: number) => {
    const payment: any = {
      groupId, payerId: new Types.ObjectId(from), receiverId: new Types.ObjectId(to), amount, status: 'pending',
      save: async () => payment, populate: async () => payment,
    };
    vi.spyOn(Payment, 'findById').mockImplementation((async () => payment) as any);
    const res = createMockRes();
    await updatePayment(createMockReq({ user: { id: to }, params: { id: 'x' }, body: { status: 'completed' } }), res);
    assert.equal(res.statusCode, 200);
    payments.push(paid(from, to, amount));
  };

  const currentBalances = () => calculateBalances(expenses, payments, group.members);

  it('la primera consulta crea y guarda el plan, y las siguientes lo reutilizan', async () => {
    assert.deepEqual(await view(), plan);
    assert.deepEqual(await view(), plan);
    assert.equal(saves, 1);
  });

  it('un grupo sin deudas no guarda nada', async () => {
    expenses = [];
    assert.deepEqual(await view(), []);
    assert.equal(saves, 0);
  });

  it('confirmar un pago solo elimina su línea y no cambia a quién pagan los demás', async () => {
    await view();
    await confirm(a, e, 1);

    assert.deepEqual(await view(), plan.slice(0, 3));
    assert.notDeepEqual(simplifyDebts(currentBalances()), plan.slice(0, 3));
    assert.equal(saves, 2);
  });

  it('confirmar un pago parcial solo reduce el importe de su línea', async () => {
    await view();
    await confirm(b, d, 2.75);
    await confirm(b, d, 0.1);

    assert.deepEqual(await view(), [plan[0], line(b, d, 5.15), plan[2], plan[3]]);
  });

  it('pagando el plan en cualquier orden se conserva el resto hasta quedar saldado', async () => {
    for (const order of [[0, 1, 2, 3], [3, 2, 1, 0], [2, 0, 3, 1], [1, 3, 0, 2]]) {
      payments = [];
      delete group.settlement;
      await view();
      const left = new Set(order);
      for (const index of order) {
        const t = plan[index]!;
        await confirm(t.from, t.to, t.amount);
        left.delete(index);
        assert.deepEqual(await view(), plan.filter((_, i) => left.has(i)));
      }
    }
  });

  it('cambiar el concepto de un gasto o que se una un miembro no rehace el plan', async () => {
    await view();
    await confirm(a, e, 1);
    expenses = expenses.map((x) => ({ ...x, concept: 'Otro', updatedAt: new Date() }));
    group.members = [...group.members, new Types.ObjectId().toString()];

    assert.deepEqual(await view(), plan.slice(0, 3));
    assert.equal(saves, 2);
  });

  it('añadir, modificar o borrar un gasto rehace y guarda el plan', async () => {
    const changes = [
      () => { expenses = [...expenses, owes(c, a, 11)]; },
      () => { expenses = [owes(a, c, 20), ...expenses.slice(1)]; },
      () => { expenses = expenses.slice(1); },
    ];
    for (const change of changes) {
      await view();
      await confirm(a, e, 0.25);
      const before = saves;
      change();
      const updated = await view();
      assert.equal(saves, before + 1);
      assert.deepEqual(updated, simplifyDebts(currentBalances()));
      assert.deepEqual(await view(), updated);
      assert.equal(saves, before + 1);
    }
  });

  it('un pago que no está en el plan o supera su línea lo rehace y las cuentas cuadran', async () => {
    for (const [from, to, amount] of [[a, d, 2], [a, e, 5]] as const) {
      payments = [];
      delete group.settlement;
      await view();
      await confirm(from, to, amount);

      const updated = await view();
      assert.deepEqual(updated, simplifyDebts(currentBalances()));
      assert.ok(planSettles(updated, currentBalances()));
    }
  });

  it('confirmar un pago en un grupo sin plan guardado no lo crea', async () => {
    await confirm(a, e, 1);
    assert.equal(saves, 0);
  });

  it('si falla al actualizar el plan el pago se confirma y el plan se rehace al consultarlo', async () => {
    await view();
    const update = vi.spyOn(Group, 'updateOne').mockImplementationOnce((async () => {
      throw new Error('DB error');
    }) as any);
    await confirm(a, e, 1);

    assert.ok(update.mock.calls.length > 0);
    assert.deepEqual(await view(), simplifyDebts(currentBalances()));
  });

  it('planSettles rechaza importes no positivos y líneas que no corresponden a una deuda', () => {
    const balances = new Map([[a, -500], [b, 500], [c, 0]]);

    assert.equal(planSettles([line(a, b, 5)], balances), true);
    assert.equal(planSettles([line(a, b, 4)], balances), false);
    assert.equal(planSettles([line(a, b, 6), line(a, b, -1)], balances), false);
    assert.equal(planSettles([line(a, b, 5), line(c, 'otro', 1)], balances), false);
    assert.equal(planSettles([line(a, c, 5), line(c, b, 5)], balances), false);
  });

  it('subtractPayment no modifica el plan original ni las demás líneas', () => {
    const original = [line(a, b, 0.3), line(a, c, 2)];

    assert.deepEqual(subtractPayment(original, paid(a, b, 0.1)), [line(a, b, 0.2), line(a, c, 2)]);
    assert.deepEqual(subtractPayment(original, paid(b, a, 0.1)), original);
    assert.deepEqual(original, [line(a, b, 0.3), line(a, c, 2)]);
  });
});
