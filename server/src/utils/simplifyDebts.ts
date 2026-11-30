export interface ExpenseLike {
  payerId: { toString(): string };
  amount: number;
  participants: { userId: { toString(): string }; share: number }[];
}

export interface PaymentLike {
  payerId: { toString(): string };
  receiverId: { toString(): string };
  amount: number;
}

export interface SimplifiedTransaction {
  from: string; // Quien debe pagar
  to: string; // Quien debe recibir
  amount: number; // En euros, con dos decimales
}

export interface SettlementLine {
  from: { toString(): string };
  to: { toString(): string };
  amount: number;
}

const toCents = (value: number) => Math.round(Number(value) * 100);

const splitAmount = (totalCents: number, participants: ExpenseLike['participants']) => {
  const totalShare = participants.reduce((acc, p) => acc + Number(p.share), 0);
  if (totalShare <= 0) return [];

  const parts = participants.map((p) => {
    const exact = (totalCents * Number(p.share)) / totalShare;
    return { userId: p.userId.toString(), cents: Math.floor(exact), remainder: exact - Math.floor(exact) };
  });

  let leftover = totalCents - parts.reduce((acc, p) => acc + p.cents, 0);
  const byRemainder = [...parts].sort((a, b) => b.remainder - a.remainder);
  // El resto siempre es menor que el número de participantes
  for (let i = 0; leftover > 0 && i < byRemainder.length; i++, leftover--) {
    byRemainder[i]!.cents += 1;
  }

  return parts;
};

export const calculateBalances = (
  expenses: ExpenseLike[],
  payments: PaymentLike[] = [],
  memberIds: string[] = [],
): Map<string, number> => {
  const balances = new Map<string, number>();
  memberIds.forEach((id) => balances.set(id, 0));

  const add = (id: string, cents: number) => balances.set(id, (balances.get(id) ?? 0) + cents);

  for (const expense of expenses) {
    const totalCents = toCents(expense.amount);
    const parts = splitAmount(totalCents, expense.participants ?? []);
    if (parts.length === 0) continue;

    add(expense.payerId.toString(), totalCents);
    for (const part of parts) {
      add(part.userId, -part.cents);
    }
  }

  for (const payment of payments) {
    const cents = toCents(payment.amount);
    add(payment.payerId.toString(), cents);
    add(payment.receiverId.toString(), -cents);
  }

  return balances;
};

export const simplifyDebts = (balances: Map<string, number>): SimplifiedTransaction[] => {
  const debtors = [...balances.entries()]
    .filter(([, cents]) => cents < 0)
    .map(([id, cents]) => ({ id, cents: -cents }));
  const creditors = [...balances.entries()]
    .filter(([, cents]) => cents > 0)
    .map(([id, cents]) => ({ id, cents }));

  const transactions: SimplifiedTransaction[] = [];

  while (debtors.length > 0 && creditors.length > 0) {
    debtors.sort((a, b) => b.cents - a.cents);
    creditors.sort((a, b) => b.cents - a.cents);

    const debtor = debtors[0]!;
    const creditor = creditors[0]!;
    const cents = Math.min(debtor.cents, creditor.cents);

    transactions.push({ from: debtor.id, to: creditor.id, amount: cents / 100 });

    debtor.cents -= cents;
    creditor.cents -= cents;
    if (debtor.cents === 0) debtors.shift();
    if (creditor.cents === 0) creditors.shift();
  }

  return transactions;
};

/**
 * El plan de pagos se guarda en el grupo (settlement) para que confirmar un pago no cambie a quién pagan los demás.
 *
 * - Al confirmar un pago se resta de su línea del plan (subtractPayment).
 * - Al consultar los saldos se comprueba si el plan guardado sigue saldando las deudas (planSettles).
 *   Si cuadra, se usa tal cual; si no (gasto nuevo, modificado o borrado, o pago fuera del plan),
 *   se rehace con simplifyDebts y se vuelve a guardar.
 */
export const planSettles = (plan: SimplifiedTransaction[], balances: Map<string, number>): boolean => {
  const rest = new Map(balances);

  for (const { from, to, amount } of plan) {
    const cents = toCents(amount);
    const isDebt = (balances.get(from) ?? 0) < 0 && (balances.get(to) ?? 0) > 0;
    if (cents <= 0 || !isDebt) return false;
    rest.set(from, rest.get(from)! + cents);
    rest.set(to, rest.get(to)! - cents);
  }

  return [...rest.values()].every((cents) => cents === 0);
};

export const subtractPayment = (plan: SimplifiedTransaction[], payment: PaymentLike): SimplifiedTransaction[] => {
  const from = payment.payerId.toString();
  const to = payment.receiverId.toString();

  return plan
    .map((t) => (t.from === from && t.to === to ? { ...t, amount: (toCents(t.amount) - toCents(payment.amount)) / 100 } : t))
    .filter((t) => t.amount !== 0);
};

export const toPlan = (settlement: SettlementLine[] = []): SimplifiedTransaction[] =>
  settlement.map(({ from, to, amount }) => ({ from: from.toString(), to: to.toString(), amount }));
