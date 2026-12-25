import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// #409 (ACEITE-409 reprovado em 7a4bb2f5): a volta do checkout nunca prende o CONTINUAR.
// 1. Saída de segurança: em 5 s, por qualquer motivo, o botão solta e a pessoa vai à Entrega
//    com o aviso que já existe (RESUME_QUOTE_FAILED). Sem texto novo.
// 2. Causa: a falta de estoque que não muda o carrinho encerra a cotação como falha, nas duas.
// 3. O rascunho do app que chega depois da saída fica de fora: não duplica, não troca a tela.

const resume = await import("../lib/checkout-resume.ts");
const { capChanges, capLines } = await import("../lib/cart-add.ts");
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const view = code(read("components/checkout/CheckoutView.tsx"));

// Relógio de mentira: guarda os timers e anda no tempo pedido.
function fakeClock() {
  let now = 0;
  let seq = 0;
  const timers = new Map();
  return {
    timers: {
      set: (fn, ms) => {
        const id = ++seq;
        timers.set(id, { fn, at: now + ms });
        return id;
      },
      clear: (id) => timers.delete(id),
    },
    advance(ms) {
      now += ms;
      for (const [id, t] of [...timers]) {
        if (t.at <= now) {
          timers.delete(id);
          t.fn();
        }
      }
    },
    pending: () => timers.size,
  };
}

// Linhas de mentira, só para o teste.
const line = (sku, qty, stock) => ({ slug: sku, sku, kind: "single", name: sku, meta: "", seller: "", price: 10, qty, stock });
const tabRun = { source: "local", mode: "ship", cep: "01001000", wanted: 3, step: 3, reached: 3 };
const appRun = { ...tabRun, source: "app" };

// A volta de ponta a ponta, só com as funções puras: o que o checkout faz em cada caso.
// `quoteAt` é quando a cotação nova termina (ms da abertura); null = nunca.
function simulate({ quoteAt, outcome }) {
  const clock = fakeClock();
  let ended = null;
  const end = (at, o) => {
    if (ended) {
      return;
    }
    ended = { at, ...resume.resumeEnding(tabRun, o, null) };
  };
  const stop = resume.resumeGuard(() => end(resume.RESUME_GIVE_UP_MS, "failed"), undefined, clock.timers);
  if (quoteAt !== null && quoteAt < resume.RESUME_GIVE_UP_MS) {
    clock.advance(quoteAt);
    end(quoteAt, outcome);
    stop();
  }
  clock.advance(10_000);
  return { ended, pending: clock.pending() };
}

test("#409 saída: o prazo é de 5 s e o guarda dispara uma vez, nem antes nem duas", () => {
  assert.equal(resume.RESUME_GIVE_UP_MS, 5000);
  const clock = fakeClock();
  let fired = 0;
  resume.resumeGuard(() => fired++, undefined, clock.timers);
  clock.advance(4999);
  assert.equal(fired, 0, "antes dos 5 s não solta");
  clock.advance(1);
  assert.equal(fired, 1, "aos 5 s solta");
  clock.advance(60_000);
  assert.equal(fired, 1, "só uma vez");
});

test("#409 saída: decidida antes, o guarda é cancelado e não mexe em nada", () => {
  const clock = fakeClock();
  let fired = 0;
  const stop = resume.resumeGuard(() => fired++, undefined, clock.timers);
  clock.advance(158);
  stop();
  clock.advance(60_000);
  assert.equal(fired, 0);
  assert.equal(clock.pending(), 0);
});

test("#409 causa: capChanges diz se o estoque muda o carrinho", () => {
  const cart = [line("a", 2, 2), line("b", 1, 5)];
  // ACEITE b, o bug: o estoque informado é o que o carrinho já tem.
  assert.equal(capChanges(cart, { a: 2 }), false);
  assert.equal(capChanges(cart, {}), false);
  assert.equal(capChanges(cart, { a: 2, b: 5 }), false);
  // 2 → 1: muda e cota de novo.
  assert.equal(capChanges(cart, { a: 1 }), true);
  // Esgotou: marca a linha, muda.
  assert.equal(capChanges(cart, { a: 0, b: 0 }), true);
  // O mesmo critério do capLines, que decide se a cotação roda de novo.
  for (const stock of [{ a: 2 }, { a: 1 }, { a: 0 }, {}, { b: 3 }]) {
    assert.equal(capChanges(cart, stock), capLines(cart, stock) !== cart, JSON.stringify(stock));
  }
});

test("#409 fim da volta: cada desfecho abre o passo e o aviso que já existiam", () => {
  const same = resume.resumeEnding(tabRun, "same", "R$ 20,00");
  assert.deepEqual([same.back, same.opens, same.reached, same.toShip, same.appNotice], [true, 3, 3, false, null]);
  assert.equal(same.text, resume.resumeShippingNote("R$ 20,00"));
  const failed = resume.resumeEnding(tabRun, "failed", null);
  assert.deepEqual([failed.back, failed.opens, failed.reached], [false, 1, 1]);
  assert.equal(failed.text, resume.RESUME_QUOTE_FAILED);
  assert.equal(failed.appNotice, resume.RESUME_QUOTE_FAILED);
  assert.equal(resume.resumeEnding(tabRun, "gone", null).text, resume.RESUME_SHIPPING_CHANGED);
  assert.equal(resume.resumeEnding({ ...tabRun, cep: "" }, "gone", null).text, resume.RESUME_BACK);
  assert.equal(resume.resumeEnding(tabRun, "cart", null).text, resume.RESUME_CART_CHANGED);
  assert.equal(resume.resumeEnding({ ...tabRun, mode: "pickup" }, "local", null).text, resume.RESUME_BACK);
  // O rascunho do app guarda o alcance de antes; o da aba volta à Entrega.
  assert.equal(resume.resumeEnding(appRun, "failed", null).reached, 3);
  assert.equal(resume.resumeEnding(appRun, "gone", null).appNotice, resume.RESUME_SHIPPING_CHANGED);
  // Retirada, juntar ou cofre que falhou viram envio; envio continua envio.
  assert.equal(resume.resumeEnding({ ...tabRun, mode: "pickup" }, "failed", null).toShip, true);
  assert.equal(resume.resumeEnding(tabRun, "failed", null).toShip, false);
  // Sem texto novo: todo aviso é um dos que já existiam.
  const known = new Set([resume.RESUME_BACK, resume.RESUME_SHIPPING_CHANGED, resume.RESUME_QUOTE_FAILED, resume.RESUME_CART_CHANGED, resume.resumeShippingNote("R$ 20,00")]);
  for (const o of ["same", "local", "gone", "failed", "cart"]) {
    for (const r of [tabRun, appRun, { ...tabRun, mode: "join", cep: "", wanted: 0 }]) {
      const e = resume.resumeEnding(r, o, "R$ 20,00");
      assert.ok(known.has(e.text), `${o}: ${e.text}`);
      assert.ok(e.appNotice === null || known.has(e.appNotice));
    }
  }
});

test("#409 ACEITE, os 8 casos e os 2 novos, no relógio", () => {
  // base: a cotação volta aos 158 ms com o mesmo frete → Pagamento.
  let s = simulate({ quoteAt: 158, outcome: resume.shippingOutcome(3, false, [{ serviceID: 3 }]) });
  assert.deepEqual([s.ended.at, s.ended.opens, s.pending], [158, 3, 0]);
  // a) loja 500: falha → Entrega com o aviso de tentar de novo.
  s = simulate({ quoteAt: 300, outcome: resume.localOutcome(null, true) });
  assert.deepEqual([s.ended.opens, s.ended.text], [1, resume.RESUME_QUOTE_FAILED]);
  // a) rede: o mesmo pela cotação por CEP.
  s = simulate({ quoteAt: 300, outcome: resume.shippingOutcome(3, true, []) });
  assert.deepEqual([s.ended.opens, s.ended.text], [1, resume.RESUME_QUOTE_FAILED]);
  // b) 2 → 1: o carrinho muda, cota de novo e o frete segue igual → Pagamento.
  assert.equal(capChanges([line("a", 2, 2)], { a: 1 }), true);
  s = simulate({ quoteAt: 400, outcome: "same" });
  assert.equal(s.ended.opens, 3);
  // b) tudo esgotou: o carrinho muda (linhas marcadas); a tela não tem botão, nada a soltar.
  assert.equal(capChanges([line("a", 2, 2)], { a: 0 }), true);
  // b) o bug: o estoque não muda o carrinho → a cotação termina como falha na hora.
  assert.equal(capChanges([line("a", 2, 2)], { a: 2 }), false);
  s = simulate({ quoteAt: 200, outcome: resume.shippingOutcome(3, true, []) });
  assert.deepEqual([s.ended.at, s.ended.opens, s.ended.text], [200, 1, resume.RESUME_QUOTE_FAILED]);
  // c) o código do app em 9 s e em 7 s: solta aos 5 s na Entrega, sem rascunho.
  for (const late of [9000, 7000]) {
    s = simulate({ quoteAt: late, outcome: "same" });
    assert.deepEqual([s.ended.at, s.ended.opens, s.ended.text], [5000, 1, resume.RESUME_QUOTE_FAILED], `${late}`);
  }
  // Novo 1: qualquer outra trava (cotação que nunca volta) solta aos 5 s.
  s = simulate({ quoteAt: null, outcome: "same" });
  assert.deepEqual([s.ended.at, s.ended.opens, s.ended.reached], [5000, 1, 1]);
  // Novo 2: a cotação que volta depois da saída não troca nada (o fim já aconteceu).
  s = simulate({ quoteAt: 6000, outcome: "same" });
  assert.equal(s.ended.at, 5000);
});

test("#409 causa, no checkout: as duas cotações encerram quando o corte não muda o carrinho", () => {
  assert.match(view, /const linesNow = useRef\(lines\);\s*linesNow\.current = lines;/);
  assert.match(
    view,
    /const changed = capChanges\(linesNow\.current, err\.stock\);\s*cap\(err\.stock\);\s*if \(!changed\) \{\s*setLocalError\(true\);\s*setLocalDone\(run\);\s*\}\s*return;/,
  );
  assert.match(
    view,
    /const changed = capChanges\(linesNow\.current, err\.stock\);\s*cap\(err\.stock\);\s*if \(!changed\) \{\s*setCarriers\(\[\]\);\s*setQuoteError\(true\);\s*setCarrierDone\(run\);\s*\}\s*return;/,
  );
  assert.equal((view.match(/capChanges\(/g) ?? []).length, 2);
});

test("#409 saída, no checkout: o guarda encerra a volta e solta o botão", () => {
  // G966: com a cotação por CEP no ar, o fim é "slow" (sem aviso no topo); a retirada fica à espera.
  assert.match(
    view,
    /resumeGuard\(\(\) => \{\s*if \(resumeSettled\.current\) \{\s*return;\s*\}\s*resumeGaveUp\.current = true;\s*restoreTaken\.current = true;\s*const r = restoringNow\.current;\s*if \(r\) \{\s*if \(r\.mode === "pickup"\) \{\s*latePickup\.current = r;\s*\}\s*endRestore\(r, giveUpOutcome\(r\.mode, quotingNow\.current\), null\);\s*return;\s*\}\s*setPendingRestore\(null\);\s*settleResume\(\);\s*\}\),\s*\[\],/,
  );
  // Prazo único, o da lib.
  assert.equal((view.match(/resumeGuard\(/g) ?? []).length, 1);
  assert.match(view, /const restoringNow = useRef<Restoring \| null>\(null\);\s*restoringNow\.current = restoring;/);
  // O mesmo fim para a cotação nova e para a saída.
  assert.match(view, /endRestore\(r, outcome, price\);/);
  assert.match(view, /const endRestore = \(r: Restoring, outcome: ResumeEnd, price: string \| null, late = false\) => \{/);
  assert.match(view, /setRestoring\(null\);\s*settleResume\(\);\s*\};/);
  // A leitura do rascunho respeita a saída.
  assert.match(view, /if \(importing \|\| lines\.length === 0 \|\| restoreTaken\.current\) \{/);
});

test("#409 rascunho tardio: chega depois da saída e fica de fora, sem duplicar nem trocar a tela", () => {
  const redeem = view.slice(view.indexOf("redeemDraft("), view.indexOf("setPendingRestore({"));
  assert.match(redeem, /if \(!draft \|\| resumeGaveUp\.current\) \{\s*trackInAppExitArrive\(exitFrom, "passo1", "codigo"\);\s*setAppTick\(\(n\) => n \+ 1\);\s*return;\s*\}/);
  // Só esse caminho aplica o rascunho do app.
  assert.equal((view.match(/setPendingRestore\(\{\s*source: "app"/g) ?? []).length, 1);
});
