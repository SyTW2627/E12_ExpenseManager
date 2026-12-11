import { describe, it, vi, afterEach } from 'vitest';
import assert from 'node:assert/strict';
import { Types } from 'mongoose';
import { computeTrustScore, refreshTrustScores, refreshAllTrustScores } from '../src/utils/trustScore.js';
import { User } from '../src/models/user.js';
import { Payment } from '../src/models/payment.js';
import { Group } from '../src/models/group.js';

describe('computeTrustScore', () => {
  it('debe dar 0 a un usuario nuevo, sin pagos ni grupos', () => {
    assert.equal(computeTrustScore(0, 0, 0), 0);
  });

  it('debe dar 90 con un grupo y sin pagos (el 100 % de pagos completados aporta 85 puntos)', () => {
    assert.equal(computeTrustScore(0, 0, 1), 90);
  });

  it('debe dar 100 si todos los pagos están completados y hay 3 grupos', () => {
    assert.equal(computeTrustScore(4, 4, 3), 100);
  });

  it('debe repartir los puntos según la tasa de pagos completados', () => {
    // 1 de 2 pagos completados: 42,5 puntos, más 5 por un grupo, redondeado a 48
    assert.equal(computeTrustScore(1, 2, 1), 48);
  });

  it('debe dar 0 si ningún pago está completado y no hay grupos', () => {
    assert.equal(computeTrustScore(0, 4, 0), 0);
  });

  it('debe limitar el bonus por grupos a 15 puntos', () => {
    // 10 grupos darían 50 puntos, pero el bonus máximo es 15
    assert.equal(computeTrustScore(0, 0, 10), 100);
  });

  it('nunca debe superar 100', () => {
    assert.equal(computeTrustScore(10, 10, 20), 100);
  });
});

describe('refreshAllTrustScores', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('debe recalcular y guardar la puntuación de todos los usuarios', async () => {
    const ana = new Types.ObjectId();
    const bea = new Types.ObjectId();
    vi.spyOn(User, 'find').mockReturnValue({ select: () => ({ lean: async () => [{ _id: ana }, { _id: bea }] }) } as any);
    vi.spyOn(Payment, 'find').mockImplementation(((filter: any) => {
      const id = filter.$or[0].payerId;
      const statuses = id === ana.toString() ? ['completed', 'pending'] : [];
      return { select: () => ({ lean: async () => statuses.map((status) => ({ status })) }) };
    }) as any);
    vi.spyOn(Group, 'countDocuments').mockResolvedValue(1 as any);
    const updateOne = vi.spyOn(User, 'updateOne').mockResolvedValue({} as any);

    await refreshAllTrustScores();

    assert.deepEqual(
      updateOne.mock.calls.map(([filter, update]) => [String((filter as any)._id), (update as any).$set.trustScore]),
      [
        [ana.toString(), 48], // 1 de 2 pagos (42,5) + 1 grupo (5)
        [bea.toString(), 90], // sin pagos (85) + 1 grupo (5)
      ]
    );
  });

  it('captura errores al recalcular sin lanzarlos y registra el fallo con console.error', async () => {
    vi.spyOn(Payment, 'find').mockImplementation((() => {
      throw new Error('DB error');
    }) as any);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    await refreshTrustScores([new Types.ObjectId().toString()]);

    assert.equal(consoleError.mock.calls.length, 1);
  });
});
