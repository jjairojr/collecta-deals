// Receita paga da tela Pedidos, sem React, para os testes.
//
// O pedido que só cobra o frete do "Enviar meu cofre" (lote 258) não é venda: as cartas
// já contaram quando entraram no cofre. O valor dele aparece à parte, como frete.

export interface RevenueOrder {
  status: string;
  totals: { totalBRL: number };
  vaultShip?: unknown;
}

export const paidStatuses = ["paid", "shipped", "delivered", "vault"];

export interface Revenue {
  salesBRL: number;
  vaultFreightBRL: number;
}

const cents = (brl: number): number => Math.round(brl * 100);

export function paidRevenue(orders: readonly RevenueOrder[]): Revenue {
  let sales = 0;
  let freight = 0;
  for (const o of orders) {
    if (!paidStatuses.includes(o.status)) {
      continue;
    }
    if (o.vaultShip) {
      freight += cents(o.totals.totalBRL);
    } else {
      sales += cents(o.totals.totalBRL);
    }
  }
  return { salesBRL: sales / 100, vaultFreightBRL: freight / 100 };
}
