import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { actorLabel, newestFirst } = await vite.ssrLoadModule("/src/arenaView.ts");
const arena = await vite.ssrLoadModule("/src/components/ArenaPage.tsx");
const { CardTable, CardItem } = await vite.ssrLoadModule("/src/components/ui/card-table.tsx");

const noop = () => {};
const player = (id) => ({ id, username: id, displayName: `Jogador ${id}` });
const render = (row) => renderToStaticMarkup(h(CardTable, { columns: [{ label: "" }] }, h(CardItem, null, row)));
const event = (id, playedAt, extra) => ({
  ...{ id, name: `Torneio ${id}`, playedAt, checkinOpen: true, checkinCode: "7131", endedAt: null },
  ...{ game: { id: 1, slug: "onepiece", name: "One Piece" }, createdBy: "dashboard", podium: [], checkins: 3, duels: 1 },
  ...extra,
});

test("quem fez pelo painel aparece como painel, e os outros nomes não mudam", () => {
  assert.equal(actorLabel("dashboard"), "painel");
  assert.equal(actorLabel("dashboard:caixa"), "painel (caixa)");
  assert.equal(actorLabel("app"), "app");
  assert.equal(actorLabel("loja"), "loja");
  assert.equal(actorLabel("meu-dashboard"), "meu-dashboard");
});

test("torneios: dia mais novo primeiro e, no mesmo dia, o criado por último", () => {
  const list = [
    event("cm1a", "2026-12-11T15:00:00.000Z"),
    event("cm1c", "2026-12-11T15:00:00.000Z"),
    event("cm1d", "2026-12-04T15:00:00.000Z"),
    // Mesmo dia com outra hora: quem manda é a criação.
    event("cm1b", "2026-12-11T18:00:00.000Z"),
    event("cm10", "2026-12-18T15:00:00.000Z"),
  ];
  assert.deepEqual(newestFirst(list).map((e) => e.id), ["cm10", "cm1c", "cm1b", "cm1a", "cm1d"]);
  assert.equal(list[0].id, "cm1a", "a lista recebida fica como estava");
});

test("a Arena não escreve dashboard no torneio, no extrato nem no X1", () => {
  const row = (ev) => render(h(arena.EventRow, { event: ev, open: false, busy: false, onToggle: noop, onCheckin: noop, onChanged: async () => {} }));
  const plain = row(event("e1", "2026-12-11T15:00:00.000Z"));
  assert.doesNotMatch(plain, /dashboard|criado por/);
  const podium = row(event("e1", "2026-12-11T15:00:00.000Z", { podium: [{ place: 1, user: player("ana") }] }));
  assert.match(podium, /1º Jogador ana/);

  const entry = { id: "p1", amount: 300, kind: "PURCHASE", reason: "compra", actor: "dashboard", createdAt: "2026-12-10T12:00:00Z", duelId: null, reversedEntryId: null, game: null, event: null };
  const statement = render(h(arena.StatementRow, { entry, reversed: false, canReverse: true, reversing: false, busy: false, onAskReverse: noop, onReverse: noop, onCancel: noop }));
  assert.match(statement, />painel</);
  assert.doesNotMatch(statement, /dashboard/);

  const duel = {
    ...{ id: "x1", status: "SETTLED", challengerStake: 100, opponentStake: 100, challengerReport: "WIN", opponentReport: "WIN" },
    ...{ outcome: "CHALLENGER", feeBurned: 10, createdAt: "2026-12-10T20:00:00Z", lockedAt: null, settledAt: null },
    ...{ firstReportAt: null, resolvedBy: "dashboard", resolveReason: "vídeo da mesa" },
    ...{ challenger: player("ana"), opponent: player("bia") },
    event: { id: "ev-1", name: "Liga", game: { slug: "onepiece", name: "One Piece" } },
  };
  const x1 = render(h(arena.DuelRow, { duel, busy: false, action: null, onAsk: noop, onCancel: noop, onResolve: noop, onAnnul: noop }));
  assert.match(x1, /decidido por painel: vídeo da mesa/);
  assert.doesNotMatch(x1, /dashboard|Decidir|Anular/);
});
