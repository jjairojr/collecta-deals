import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { decidedText, duelFee, payoutText } = await vite.ssrLoadModule("/src/arenaDuel.ts");
const { reverseOnce } = await vite.ssrLoadModule("/src/arenaReversal.ts");
const { ApiError } = await vite.ssrLoadModule("/src/errors.ts");

const duel = (challengerStake, opponentStake) => ({
  challenger: { id: "a", username: "ana", displayName: "Ana" },
  opponent: { id: "b", username: "bia", displayName: "Bia" },
  challengerStake,
  opponentStake,
});

test("X1: queima 10% da aposta de quem perde, arredondada para baixo", () => {
  assert.equal(duelFee(500), 50);
  assert.equal(duelFee(6000), 600);
  assert.equal(duelFee(1009), 100);
  assert.equal(duelFee(9), 0);
  assert.equal(
    payoutText(duel(500, 500), "CHALLENGER"),
    "Ana recebe 950 Collectas: 500 da própria aposta e 450 da aposta de Bia. 50 são queimados na taxa. Bia não recebe nada.",
  );
  // Apostas diferentes: a taxa segue quem perde, não quem chamou.
  assert.match(payoutText(duel(1000, 6000), "CHALLENGER"), /^Ana recebe 6\.400 Collectas: 1\.000 .* 5\.400 .* 600 são queimados/);
  assert.match(payoutText(duel(1000, 6000), "OPPONENT"), /^Bia recebe 6\.900 Collectas: 6\.000 .* 900 .* 100 são queimados .* Ana não recebe nada\.$/);
  assert.match(payoutText(duel(15, 9), "OPPONENT"), / 1 é queimado na taxa\./);
  assert.match(payoutText(duel(15, 9), "CHALLENGER"), / Nada é queimado\./);
  assert.equal(payoutText(duel(1000, 6000), "DRAW"), "Cada um recebe de volta o que apostou: 1.000 para Ana e 6.000 para Bia.");
});

test("X1 decidido: o queimado é o que a Arena respondeu, não a conta do painel", () => {
  assert.equal(decidedText(duel(500, 500), "OPPONENT", 77), "X1 decidido: venceu Bia. 77 Collectas queimados.");
  assert.equal(decidedText(duel(500, 500), "DRAW", 0), "X1 decidido: empate. Cada um recebeu de volta o que apostou.");
});

const ana = { id: "a", username: "ana", displayName: "Ana" };
const entry = (id, reversedEntryId = null) => ({ id, reversedEntryId });

function calls({ fail, page, balance }) {
  const seen = [];
  return {
    seen,
    reverse: async (id, reason) => {
      seen.push([id, reason]);
      if (fail) {
        throw fail;
      }
    },
    statement: async () => {
      if (!page) {
        throw new Error("fora do ar");
      }
      return page;
    },
    balance: async () => {
      if (balance === undefined) {
        throw new Error("fora do ar");
      }
      return balance;
    },
  };
}
const lost = new TypeError("Failed to fetch");

test("estorno: 1 envio, do lançamento pedido", async () => {
  const c = calls({});
  await reverseOnce(c, ana, "e1", "valor errado");
  assert.deepEqual(c.seen, [["e1", "valor errado"]]);
});

test("estorno recusado mostra o saldo de agora; sem saldo, fica só o motivo", async () => {
  const no = new ApiError(409, "O jogador já usou esses Collectas, não dá para estornar");
  const page = { entries: [entry("e1")], nextCursor: null };
  await assert.rejects(reverseOnce(calls({ fail: no, page, balance: 100 }), ana, "e1", "x"), {
    message: "O jogador já usou esses Collectas, não dá para estornar. Saldo agora: 100 Collectas.",
  });
  await assert.rejects(reverseOnce(calls({ fail: no, page, balance: 0 }), ana, "e1", "x"), { message: /Saldo agora: 0 Collectas\.$/ });
  await assert.rejects(reverseOnce(calls({ fail: no, page }), ana, "e1", "x"), {
    message: "O jogador já usou esses Collectas, não dá para estornar",
  });
});

test("estorno sem resposta: quem diz se entrou é o extrato", async () => {
  const c = calls({ fail: lost, page: { entries: [entry("r1", "e1"), entry("e1")], nextCursor: null } });
  await reverseOnce(c, ana, "e1", "x");
  assert.equal(c.seen.length, 1, "não reenvia sozinho");
  // Estorno de outro lançamento não conta.
  const other = { entries: [entry("r2", "e2"), entry("e1")], nextCursor: "mais" };
  await assert.rejects(reverseOnce(calls({ fail: lost, page: other }), ana, "e1", "x"), { message: /não aparece no extrato/ });
  const far = { entries: [entry("e9")], nextCursor: "mais" };
  await assert.rejects(reverseOnce(calls({ fail: lost, page: far }), ana, "e1", "x"), { message: /Não sabemos se o estorno entrou/ });
  await assert.rejects(reverseOnce(calls({ fail: lost }), ana, "e1", "x"), { message: /Não sabemos se o estorno entrou/ });
});

test("segundo estorno recusado porque o primeiro já entrou: conta como feito", async () => {
  const already = new ApiError(409, "Esse lançamento já foi estornado");
  await reverseOnce(calls({ fail: already, page: { entries: [entry("r1", "e1")], nextCursor: null }, balance: 5 }), ana, "e1", "x");
});
