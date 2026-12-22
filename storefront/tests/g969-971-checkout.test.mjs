import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G969, G970, G971 (gaps.md; design.md, rodada #459):
// G969: troca Pix→Cartão com a cotação do cartão parada. Até ela chegar, a barra e o resumo não
//       somam o frete do Pix: total sem o frete, "calculando..." no frete e
//       "Calculando o frete do cartão..." no lugar de "cartão em até 6x". Nenhum valor novo.
// G970: volta com retirada de 7 s. Aos 5 s, Entrega sem erro. A resposta termina a volta: retirada
//       marcada e Pagamento se deu certo; o aviso da retirada só se falhou de fato.
// G971: o CONTINUAR sem frete leva a tela ao CEP, logo acima das opções.

const resume = await import("../lib/checkout-resume.ts");
const wait = await import("../lib/quote-wait.ts");
const problems = await import("../lib/checkout-problems.ts");
const { brl } = await import("../lib/format.ts");
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const view = code(read("components/checkout/CheckoutView.tsx"));

// ---------- G969 ----------

test("G969 textos: os da Designer, um por pagamento", () => {
  assert.equal(wait.SHIPPING_PENDING_TEXT.card, "Calculando o frete do cartão...");
  assert.equal(wait.SHIPPING_PENDING_TEXT.pix, "Calculando o frete do Pix...");
  assert.deepEqual(Object.keys(wait.SHIPPING_PENDING_TEXT).sort(), ["card", "pix"]);
});

test("G969 espera: só no envio, com frete marcado e cotação no ar", () => {
  for (const mode of ["ship", "pickup", "join", "vault"]) {
    for (const chosen of [true, false]) {
      for (const quoting of [true, false]) {
        const want = mode === "ship" && chosen && quoting;
        assert.equal(wait.shippingPending(mode, chosen, quoting), want, JSON.stringify({ mode, chosen, quoting }));
      }
    }
  }
});

test("G969 total mostrado: sem o frete enquanto espera, o de sempre depois", () => {
  // O caso da Designer: itens R$ 85,80 + PAC do Pix R$ 22,50 = R$ 108,30.
  assert.equal(wait.shownTotal(8580, 2250, 0, false), 10830);
  assert.equal(brl(wait.shownTotal(8580, 2250, 0, true)), brl(8580));
  // Desconto continua descontado; nunca abaixo de zero.
  assert.equal(wait.shownTotal(8580, 2250, 1000, true), 7580);
  assert.equal(wait.shownTotal(8580, 2250, 1000, false), 9830);
  assert.equal(wait.shownTotal(500, 2250, 1000, true), 0);
  assert.equal(wait.shownTotal(500, 2250, 1000, false), 1750);
});

// A barra do celular e o resumo do computador, com as mesmas regras da tela.
function shown({ mode = "ship", chosen, quoting, payment, items = 8580, ship = 2250, discount = 0, note }) {
  const waits = wait.shippingPending(mode, chosen !== null, quoting);
  const shownChosen = waits ? null : chosen;
  return {
    label: shownChosen ? "TOTAL" : "SEM O FRETE",
    total: brl(wait.shownTotal(items, ship, discount, waits)),
    freight: waits ? "CALCULANDO..." : ship === 0 ? "GRATIS" : brl(ship),
    note: waits ? wait.SHIPPING_PENDING_TEXT[payment] : note,
  };
}

test("G969 Pix→Cartão com a cotação do cartão parada: nada de R$ 108,30 no cartão", () => {
  const pac = { serviceID: 1 };
  // Antes da troca: Pix com PAC, como era.
  assert.deepEqual(shown({ chosen: pac, quoting: false, payment: "pix", note: "no Pix" }), {
    label: "TOTAL",
    total: brl(10830),
    freight: brl(2250),
    note: "no Pix",
  });
  // Trocou para o cartão: a lista do Pix segue na tela, a cotação do cartão no ar.
  const during = shown({ chosen: pac, quoting: true, payment: "card", note: "cartão em até 6x" });
  assert.deepEqual(during, {
    label: "SEM O FRETE",
    total: brl(8580),
    freight: "CALCULANDO...",
    note: "Calculando o frete do cartão...",
  });
  assert.notEqual(during.total, brl(10830));
  // A cotação do cartão chegou: volta o de sempre, com o frete que vier (exemplo: R$ 24,00).
  assert.deepEqual(shown({ chosen: pac, quoting: false, payment: "card", ship: 2400, note: "cartão em até 6x" }), {
    label: "TOTAL",
    total: brl(10980),
    freight: brl(2400),
    note: "cartão em até 6x",
  });
  // A volta Cartão→Pix também espera.
  assert.equal(shown({ chosen: pac, quoting: true, payment: "pix", note: "no Pix" }).note, "Calculando o frete do Pix...");
});

test("G969 primeira cotação, retirada e sem frete marcado ficam como eram", () => {
  // Sem frete marcado: já era "SEM O FRETE" com os itens, e a nota de sempre.
  const first = shown({ chosen: null, quoting: true, payment: "card", ship: 0, note: "cartão em até 6x" });
  assert.deepEqual([first.label, first.total, first.note], ["SEM O FRETE", brl(8580), "cartão em até 6x"]);
  const pickup = shown({ mode: "pickup", chosen: { serviceID: -1 }, quoting: true, payment: "card", ship: 0, note: "x" });
  assert.deepEqual([pickup.label, pickup.total, pickup.freight, pickup.note], ["TOTAL", brl(8580), "GRATIS", "x"]);
});

test("G969 no checkout: a conta da espera e o que a barra e o resumo mostram", () => {
  assert.match(view, /const totalCents = Math\.max\(itemsCents \+ shippingCents - discountCents, 0\);/);
  assert.match(view, /const shippingWaits = shippingPending\(mode, chosen !== null, quoting\);/);
  assert.match(view, /const shownChosen = shippingWaits \? null : chosen;/);
  assert.match(view, /const shownTotalCents = shownTotal\(itemsCents, shippingCents, discountCents, shippingWaits\);/);
  // Resumo do computador.
  assert.match(view, /value=\{\s*shippingWaits\s*\? "calculando\.\.\."\s*: chosen/);
  assert.match(view, /\{shownChosen \? "TOTAL" : "TOTAL SEM O FRETE"\}<\/span>\s*<span className="font-pixel text-\[18px\] text-brand sm:text-\[22px\]">\{brl\(shownTotalCents\)\}<\/span>/);
  assert.match(view, /<p className="mt-2 text-xs text-muted">\{shippingWaits \? SHIPPING_PENDING_TEXT\[payment\] : methodNote\}<\/p>/);
  // Barra do celular.
  assert.match(view, /\{shippingWaits \? "CALCULANDO\.\.\." : shippingCents === 0 \? "GRATIS" : brl\(shippingCents\)\}/);
  assert.match(view, /\{shownChosen \? "TOTAL" : "SEM O FRETE"\}/);
  assert.match(view, /\{shippingWaits \? SHIPPING_PENDING_TEXT\[payment\] : barNote\}/);
  // Nenhum outro total na barra ou no resumo: o pedido e a revisão seguem com totalCents.
  assert.equal((view.match(/\{brl\(shownTotalCents\)\}/g) ?? []).length, 2);
  assert.equal((view.match(/SHIPPING_PENDING_TEXT\[payment\]/g) ?? []).length, 2);
  // O CONTINUAR segue travado na espera (G966): a nota diz o porquê.
  assert.match(view, /const actionDisabled = submitting \|\| !resumeReady \|\| shipLocked\(quoting, slowShown, mode\);/);
});

// ---------- G970 ----------

// Relógio de mentira: anda 1 ms por vez, dispara timers e eventos de fora.
function fakeClock() {
  let now = 0;
  let seq = 0;
  const timers = new Map();
  const at = [];
  return {
    get now() {
      return now;
    },
    timers: {
      set: (fn, ms) => {
        const id = ++seq;
        timers.set(id, { fn, at: now + ms });
        return id;
      },
      clear: (id) => timers.delete(id),
    },
    at: (t, fn) => at.push({ t, fn }),
    run(until) {
      while (now < until) {
        now += 1;
        for (const [id, t] of [...timers]) {
          if (t.at <= now) {
            timers.delete(id);
            t.fn();
          }
        }
        for (const e of at.filter((e) => e.t === now)) {
          e.fn();
        }
      }
    },
  };
}

// A volta com retirada de ponta a ponta: o que a aba e o app mostram, e quantas vezes a volta conta.
function pickupRun({ source = "local", answerAt, fails = false, gone = false, touchAt = null }) {
  const clock = fakeClock();
  const r = { source, mode: "pickup", cep: "", wanted: 0, step: 3, reached: 3 };
  const screen = { mode: "pickup", step: null, note: undefined, appNotice: undefined, counted: 0 };
  let ended = false;
  let late = null;
  let touched = false;
  const end = (outcome, isLate = false) => {
    const e = resume.resumeEnding(r, outcome, null);
    if (e.toShip) {
      screen.mode = "ship";
    }
    screen.step = e.opens;
    if (source === "app") {
      screen.appNotice = e.appNotice;
    } else {
      screen.note = e.text;
    }
    if (!isLate) {
      screen.counted += 1;
    }
  };
  resume.resumeGuard(
    () => {
      if (ended) {
        return;
      }
      ended = true;
      late = r;
      end(resume.giveUpOutcome(r.mode, true));
    },
    undefined,
    clock.timers,
  );
  if (touchAt !== null) {
    clock.at(touchAt, () => {
      touched = true;
      late = null;
    });
  }
  const outcome = () => resume.localOutcome(fails || gone ? null : { serviceID: -1 }, fails);
  clock.at(answerAt, () => {
    if (!ended) {
      ended = true;
      if (outcome() === "local") {
        screen.mode = "pickup";
      }
      end(outcome());
      return;
    }
    if (late && resume.latePickupTakes({ touched, mode: screen.mode, cepNow: "", cepThen: late.cep, carrierID: null })) {
      late = null;
      const o = outcome();
      if (o === "local") {
        screen.mode = "pickup";
      }
      end(o, true);
    }
  });
  return {
    at: (t) => {
      clock.run(t);
      return { ...screen };
    },
  };
}

test("G970 saída dos 5 s com retirada: Entrega, sem aviso, a volta conta uma vez", () => {
  const s = pickupRun({ answerAt: 7000 });
  assert.equal(s.at(4999).step, null);
  const five = s.at(5000);
  assert.deepEqual([five.mode, five.step, five.note, five.counted], ["ship", 1, null, 1]);
  const six = s.at(6999);
  assert.deepEqual([six.step, six.note], [1, null], "nada de erro entre 5 s e 7 s");
});

test("G970 retirada chega aos 7 s, sem mexer: Pagamento com 'Voltamos', sem erro antes", () => {
  const s = pickupRun({ answerAt: 7000 });
  assert.equal(s.at(5000).note, null);
  const seven = s.at(7000);
  assert.deepEqual([seven.mode, seven.step, seven.note, seven.counted], ["pickup", 3, resume.RESUME_BACK, 1]);
});

test("G970 retirada falha aos 7 s, sem mexer: o aviso da retirada só aparece aí", () => {
  const s = pickupRun({ answerAt: 7000, fails: true });
  assert.deepEqual([s.at(5000).note, s.at(6999).note], [null, null]);
  const seven = s.at(7000);
  assert.deepEqual([seven.mode, seven.step, seven.note, seven.counted], ["ship", 1, resume.RESUME_PICKUP_FAILED, 1]);
  const later = s.at(12_000);
  assert.equal(later.note, resume.RESUME_PICKUP_FAILED, "o aviso fica: agora é verdade");
});

test("G970 retirada some (sem opção) aos 7 s: o aviso de sempre, sem 'Voltamos'", () => {
  const seven = pickupRun({ answerAt: 7000, gone: true }).at(7000);
  assert.equal(resume.localOutcome(null, false), "gone");
  assert.deepEqual([seven.mode, seven.step, seven.counted], ["ship", 1, 1]);
  assert.notEqual(seven.note, resume.RESUME_BACK);
  assert.notEqual(seven.note, null);
});

test("G970 mexeu antes da resposta: nada muda, nem no sucesso nem na falha", () => {
  for (const fails of [false, true]) {
    for (const touchAt of [2000, 6000]) {
      const seven = pickupRun({ answerAt: 7000, fails, touchAt }).at(8000);
      assert.deepEqual([seven.mode, seven.step, seven.note, seven.counted], ["ship", 1, null, 1], JSON.stringify({ fails, touchAt }));
    }
  }
});

test("G970 no app: o mesmo, com o aviso do app", () => {
  const ok = pickupRun({ source: "app", answerAt: 7000 });
  assert.equal(ok.at(5000).appNotice, null);
  assert.deepEqual([ok.at(7000).mode, ok.at(7000).step], ["pickup", 3]);
  const bad = pickupRun({ source: "app", answerAt: 7000, fails: true });
  assert.equal(bad.at(5000).appNotice, null);
  assert.equal(bad.at(7000).appNotice, resume.RESUME_PICKUP_FAILED);
});

test("G970 a tempo segue igual: sucesso volta marcado, falha com o aviso da retirada", () => {
  const ok = pickupRun({ answerAt: 300 }).at(10_000);
  assert.deepEqual([ok.mode, ok.step, ok.note, ok.counted], ["pickup", 3, resume.RESUME_BACK, 1]);
  const bad = pickupRun({ answerAt: 300, fails: true }).at(10_000);
  assert.deepEqual([bad.mode, bad.step, bad.note, bad.counted], ["ship", 1, resume.RESUME_PICKUP_FAILED, 1]);
});

test("G970 saída dos 5 s: retirada sempre 'slow'; juntar e cofre seguem 'failed'", () => {
  for (const q of [true, false]) {
    assert.equal(resume.giveUpOutcome("pickup", q), "slow");
    assert.equal(resume.giveUpOutcome("join", q), "failed");
    assert.equal(resume.giveUpOutcome("vault", q), "failed");
  }
  assert.equal(resume.giveUpOutcome("ship", true), "slow");
  assert.equal(resume.giveUpOutcome("ship", false), "failed");
});

test("G970 no checkout: a resposta tardia termina a volta com o que chegou", () => {
  assert.match(
    view,
    /latePickup\.current = null;\s*if \(!latePickupTakes\(\{ touched: touched\.current, mode, cepNow: cepDigits, cepThen: r\.cep, carrierID \}\)\) \{\s*return;\s*\}\s*const outcome = localOutcome\(pickupOption, localError\);\s*if \(outcome === "local"\) \{\s*setMode\("pickup"\);\s*\}\s*endRestore\(r, outcome, null, true\);/,
  );
  // O aviso que chega tarde não é apagado logo em seguida.
  assert.doesNotMatch(view, /if \(late\) \{\s*setNotice/);
  assert.doesNotMatch(view, /RESUME_PICKUP_FAILED/);
  // Contada uma vez só, na saída dos 5 s.
  assert.match(view, /if \(!late\) \{\s*trackCheckoutResume\(/);
});

// ---------- G971 ----------

test("G971 o frete que falta mostra a partir do CEP; o resto fica no próprio campo", () => {
  assert.equal(problems.revealFrom("shipping"), "cep");
  for (const f of ["cep", "name", "email", "phone", "cpf", "street", "number", "district", "city", "state"]) {
    assert.equal(problems.revealFrom(f), f, f);
  }
});

test("G971 no checkout: a tela vai ao CEP e o cursor às opções", () => {
  const effect = view.slice(view.indexOf("const el = pointed && fieldAt(pointed.field);"), view.indexOf("}, [pointed]);"));
  assert.match(effect, /const target = el\.querySelector<HTMLElement>\('\[role="radio"\]'\) \?\? el;/);
  assert.match(effect, /const from = fieldAt\(revealFrom\(pointed\.field\)\) \?\? el;/);
  assert.match(effect, /const block = from\.closest\("label, \[data-field\]"\) \?\? from\.parentElement \?\? from;/);
  assert.match(effect, /const top = block\.getBoundingClientRect\(\)\.top;/);
  assert.match(effect, /target\.focus\(\{ preventScroll: true \}\);/);
  // O CEP é um campo de nome "cep"; as opções, data-field="shipping".
  assert.match(view, /name="cep"/);
  assert.match(view, /<div data-field="shipping">/);
});
