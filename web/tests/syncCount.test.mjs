import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { countByStatus, syncBadge, syncFirstTab } = await vite.ssrLoadModule("/src/syncCount.ts");
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

// Lote 261 (G801): tarefa com erro ainda está à venda na Liga. Ela não pode sumir do número do menu.
test("G801: o número do menu soma pendentes e com erro", () => {
  assert.deepEqual(syncBadge({ pending: 3, error: 2 }), { count: 5, alert: true, label: "3 pendentes, 2 com erro" });
  assert.deepEqual(syncBadge({ pending: 0, error: 1 }), { count: 1, alert: true, label: "1 com erro" });
  assert.deepEqual(syncBadge({ pending: 1, error: 0 }), { count: 1, alert: false, label: "1 pendente" });
  assert.equal(syncBadge({ pending: 0, error: 0 }).count, 0);
});

test("G801: o menu lê as duas filas, e o selo fica vermelho só com erro", () => {
  const hook = read("../src/useSyncPending.ts");
  assert.match(hook, /listSyncQueue\("pending"\)/);
  assert.match(hook, /listSyncQueue\("error"\)/);
  assert.match(read("../src/App.tsx"), /sincronizar: syncBadge\(syncPending\)/);
  const item = read("../src/components/ui/sidebar.tsx");
  assert.match(item, /countTone === "calm" \? "bg-amber-400 text-black" : "bg-rose-500 text-white"/);
  assert.match(item, /aria-label=\{countLabel \|\| plural\(count, "novo", "novos"\)\}/);
});

test("G801: a página abre em Com erro quando houver", () => {
  assert.equal(syncFirstTab(countByStatus([{ status: "pending" }, { status: "error" }, { status: "done" }])), "error");
  assert.equal(syncFirstTab(countByStatus([{ status: "pending" }, { status: "done" }])), "pending");
  assert.equal(syncFirstTab(countByStatus([])), "pending");
  assert.match(read("../src/components/SyncQueuePage.tsx"), /setStatus\(syncFirstTab\(countByStatus\(r\.tasks\)\)\)/);
});

test("G801: o erro da tarefa tem letra de ler, não de nota", () => {
  const page = read("../src/components/SyncQueuePage.tsx");
  assert.doesNotMatch(page, /text-\[10px\] text-rose-300">\{t\.error\}/);
  assert.match(page, /break-words text-xs font-medium text-rose-200">\s*Erro: \{t\.error\}/);
});
