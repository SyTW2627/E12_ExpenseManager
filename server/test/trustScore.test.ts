import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { computeTrustScore } from '../src/utils/trustScore.js';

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
