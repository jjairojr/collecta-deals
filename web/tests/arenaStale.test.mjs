import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { StaleContext } = await vite.ssrLoadModule("/src/staleList.ts");
const { listReader } = await vite.ssrLoadModule("/src/listReader.ts");
const arena = await vite.ssrLoadModule("/src/components/ArenaPage.tsx");
const { Table, TableBody } = await vite.ssrLoadModule("/src/components/ui/table.tsx");

const NOTICE = "A gravação entrou, mas a lista está desatualizada.";
const noop = () => {};
const player = (id) => ({ id, username: id, displayName: `Jogador ${id}` });

// A tela da Arena lê a lista com arenaReader + listReader (o useLoad). Um servidor de
// mentira: decidir o X1 sempre entra, a releitura da lista pode falhar.
function duelServer() {
  const duel = {
    ...{ id: "x1-1", status: "DISPUTED", challengerStake: 100, opponentStake: 100, challengerReport: "WIN" },
    ...{ opponentReport: "WIN", outcome: null, feeBurned: 0, createdAt: "2026-12-10T20:00:00Z", lockedAt: null },
    ...{ settledAt: null, firstReportAt: null, resolvedBy: null, resolveReason: null },
    challenger: player("ana"),
    opponent: player("bia"),
    event: { id: "ev-1", name: "Liga de sábado", game: { slug: "onepiece", name: "One Piece" } },
  };
  let broken = false;
  return {
    resolve: () => Object.assign(duel, { status: "SETTLED", outcome: "CHALLENGER" }),
    list: async () => {
      if (broken) {
        throw new Error("Arena Collecta indisponível no momento");
      }
      return [{ ...duel }];
    },
    setBroken: (v) => (broken = v),
  };
}

const inTable = (stale, row) =>
  renderToStaticMarkup(h(StaleContext.Provider, { value: stale }, h(Table, null, h(TableBody, null, row))));
// Um botão só: o ícone não pode atravessar para o botão seguinte.
const button = (html, label) => html.match(new RegExp(`<button[^>]*>(?:(?!</button>).)*?${label}</button>`))?.[0];
const disabled = (html, label) => {
  const found = button(html, label);
  assert.ok(found, `botão ${label} na tela`);
  return /^<button[^>]*\sdisabled=""/.test(found);
};
const count = (html, text) => html.split(text).length - 1;

test("X1 decidido e lista que não relê: aviso no X1, Decidir e Anular desligados até atualizar", async () => {
  const server = duelServer();
  let duels = null;
  let state = null;
  const reader = listReader(arena.arenaReader(server.list, "falha ao carregar os X1"), (v) => (duels = v), (s) => (state = s), "x");
  await reader.load();
  assert.equal(duels[0].status, "DISPUTED");

  server.resolve();
  server.setBroken(true);
  await reader.saved("x1-1");
  assert.equal(duels[0].status, "DISPUTED", "a tela ainda mostra o X1 em disputa");
  assert.equal(state.staleAt, "x1-1");
  assert.equal(state.error, "Arena Collecta indisponível no momento");

  const row = (stale) =>
    inTable(stale, h(arena.DuelRow, { duel: duels[0], busy: false, action: null, onAsk: noop, onCancel: noop, onResolve: noop, onAnnul: noop }));
  const html = row({ at: state.staleAt, refresh: reader.load });
  assert.equal(count(html, NOTICE), 1);
  assert.ok(html.indexOf(NOTICE) > html.indexOf("Liga de sábado"), "o aviso vem logo depois da linha do X1");
  assert.ok(disabled(html, "Decidir"));
  assert.ok(disabled(html, "Anular"));
  assert.ok(!disabled(html, "Atualizar a lista"));

  server.setBroken(false);
  await reader.load();
  assert.equal(state.staleAt, null);
  assert.equal(duels[0].status, "SETTLED");
  const fresh = row(null);
  assert.equal(count(fresh, NOTICE), 0);
});

test("outro item gravado: a linha avisa só no item certo, mas nenhum botão que grava fica ligado", () => {
  const stale = { at: "outro", refresh: async () => {} };
  const member = { ...player("ana"), arenaStatus: "MEMBER", arenaMinor: false, arenaRequestedAt: null, arenaApprovedAt: null, pointsBalance: 500, checkins: 2 };
  const html = inTable(
    stale,
    h(arena.MemberRow, {
      member,
      busy: false,
      open: false,
      removing: false,
      onToggle: noop,
      onMinor: noop,
      onAskRemove: noop,
      onRemove: noop,
      onCancelRemove: noop,
      onChanged: async () => {},
    }),
  );
  assert.equal(count(html, NOTICE), 0);
  assert.ok(disabled(html, "Remover"));
  assert.ok(!disabled(html, "Extrato"), "abrir o extrato não grava");
  assert.match(html, /<input[^>]*type="checkbox"[^>]*disabled=""/);
});

test("cada linha que grava na Arena avisa e se desliga com a lista velha", () => {
  const stale = (at) => ({ at, refresh: async () => {} });

  const pending = { ...player("p1"), arenaStatus: "PENDING", arenaMinor: false, arenaRequestedAt: null, arenaApprovedAt: null, pointsBalance: 0, createdAt: "2026-12-01T12:00:00Z" };
  const p = inTable(stale("p1"), h(arena.PendingRow, { player: pending, busy: false, onApprove: noop, onReject: noop }));
  assert.equal(count(p, NOTICE), 1);
  assert.ok(disabled(p, "Aprovar"));
  assert.ok(disabled(p, "Recusar"));

  const entry = { id: "e1", amount: 300, kind: "PURCHASE", reason: "compra", actor: "loja", createdAt: "2026-12-10T12:00:00Z", duelId: null, reversedEntryId: null, game: null, event: null };
  const s = inTable(
    stale("e1"),
    h(arena.StatementRow, { entry, reversed: false, canReverse: true, reversing: false, busy: false, onAskReverse: noop, onReverse: noop, onCancel: noop }),
  );
  assert.equal(count(s, NOTICE), 1);
  assert.ok(disabled(s, "Estornar"));

  const event = { id: "ev1", name: "Liga", playedAt: "2026-12-12T12:00:00Z", checkinOpen: true, checkinCode: "ABCD", endedAt: null, game: { id: 1, slug: "onepiece", name: "One Piece" }, createdBy: "loja", podium: [], checkins: 3, duels: 1 };
  const e = inTable(stale("ev1"), h(arena.EventRow, { event, open: false, busy: false, onToggle: noop, onCheckin: noop, onChanged: async () => {} }));
  assert.equal(count(e, NOTICE), 1);
  assert.ok(disabled(e, "Aberto"), "abrir ou fechar o check-in fica desligado");

  const fresh = inTable(null, h(arena.EventRow, { event, open: false, busy: false, onToggle: noop, onCheckin: noop, onChanged: async () => {} }));
  assert.ok(!disabled(fresh, "Aberto"));
});
