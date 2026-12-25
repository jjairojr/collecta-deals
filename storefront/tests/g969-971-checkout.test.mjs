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
// G972 (ACEITE-459): o aviso da retirada que falhou sai com outro CEP; de volta à Entrega durante a
//       espera do cartão, a mesma linha da G969 e as opções sem o preço do Pix.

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
  // G1089: o resumo escreve o mesmo total da espera, sem quebra (brlTogether).
  assert.match(view, /const totalText = brlTogether\(shownTotalCents\);/);
  assert.match(view, /\{shownChosen \? "TOTAL" : "TOTAL SEM O FRETE"\}<\/span>\s*<span className=\{`font-pixel text-\[18px\] text-brand sm:text-\[22px\] \$\{totalLgSize\(totalText\)\}`\}>\{totalText\}<\/span>/);
  assert.match(view, /<p className="mt-2 text-xs text-muted">\{shippingWaits \? SHIPPING_PENDING_TEXT\[payment\] : methodNote\}<\/p>/);
  // Barra do celular.
  assert.match(view, /\{shippingWaits \? "CALCULANDO\.\.\." : shippingCents === 0 \? "GRATIS" : brl\(shippingCents\)\}/);
  assert.match(view, /\{shownChosen \? "TOTAL" : "SEM O FRETE"\}/);
  assert.match(view, /\{shippingWaits \? SHIPPING_PENDING_TEXT\[payment\] : barNote\}/);
  // Nenhum outro total na barra ou no resumo: o pedido e a revisão seguem com totalCents.
  // A barra com brl(shownTotalCents); o resumo com totalText, que vem do mesmo shownTotalCents.
  assert.equal((view.match(/\{brl\(shownTotalCents\)\}/g) ?? []).length, 1);
  assert.equal((view.match(/\{totalText\}/g) ?? []).length, 1);
  assert.equal((view.match(/\{brl\(totalCents\)\}/g) ?? []).length, 0);
  // Barra, resumo e (G972) a linha da Entrega.
  assert.equal((view.match(/SHIPPING_PENDING_TEXT\[payment\]/g) ?? []).length, 3);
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

// ---------- G969: o caso exato do ACEITE-459 ----------

test("G969 ACEITE-459: R$ 737,50 de 0 s a 62 s vira R$ 715,00 sem o frete; aos 62 s, R$ 742,50", () => {
  // Lab da QA: itens no cartão R$ 715,00; PAC do Pix R$ 22,50; PAC do cartão R$ 27,50 (preço de lab).
  const clock = fakeClock();
  const s = { payment: "pix", quoting: false, ship: 2250, chosen: { serviceID: 1 } };
  const items = { pix: 65000, card: 71500 };
  const bar = () => {
    const v = shown({ chosen: s.chosen, quoting: s.quoting, payment: s.payment, items: items[s.payment], ship: s.ship, note: "nota" });
    return [v.label, v.total, v.freight, v.note];
  };
  assert.deepEqual(bar(), ["TOTAL", brl(67250), brl(2250), "nota"], "Pix com PAC: R$ 672,50");
  s.payment = "card";
  s.quoting = true;
  clock.at(62_100, () => {
    s.quoting = false;
    s.ship = 2750;
  });
  // O que a barra mostrava antes: 715,00 + 22,50.
  assert.equal(brl(wait.shownTotal(71500, 2250, 0, false)), brl(73750));
  for (const t of [100, 1000, 5000, 7000, 10_000, 15_000, 18_000, 30_000, 60_000, 62_099]) {
    clock.run(t);
    const v = bar();
    assert.deepEqual(v, ["SEM O FRETE", brl(71500), "CALCULANDO...", "Calculando o frete do cartão..."], String(t));
    assert.notEqual(v[1], brl(73750), String(t));
  }
  clock.run(62_100);
  assert.deepEqual(bar(), ["TOTAL", brl(74250), brl(2750), "nota"]);
});

// ---------- G972 ----------

test("G972 aviso da retirada que falhou: sai quando o CEP muda; o do frete fica", () => {
  const pickup = { step: 1, text: resume.RESUME_PICKUP_FAILED };
  const quote = { step: 1, text: resume.RESUME_QUOTE_FAILED };
  const back = { step: 3, text: resume.RESUME_BACK };
  assert.equal(resume.noteAfterCEPChange(pickup), null);
  assert.equal(resume.noteAfterCEPChange(quote), quote, "ponto 4: o aviso do frete fica com outro CEP");
  assert.equal(resume.noteAfterCEPChange(back), back);
  assert.equal(resume.noteAfterCEPChange(null), null);
});

// O ponto 5 do ACEITE com outro CEP: a volta da retirada falha, a pessoa digita um CEP.
function cepAfterPickupFails({ answerAt, typeAt, cep = "74000000" }) {
  const s = pickupRun({ answerAt, fails: true });
  const screen = s.at(typeAt - 1);
  let note = screen.note ? { step: screen.step, text: screen.note } : null;
  // onCEP: os dígitos mudaram.
  if (cep !== "") {
    note = resume.noteAfterCEPChange(note);
  }
  return { before: screen.note, after: note?.text ?? null };
}

test("G972 retirada que falha e outro CEP: o aviso some, a tempo ou tarde", () => {
  const onTime = cepAfterPickupFails({ answerAt: 300, typeAt: 2000 });
  assert.deepEqual([onTime.before, onTime.after], [resume.RESUME_PICKUP_FAILED, null]);
  const late = cepAfterPickupFails({ answerAt: 7000, typeAt: 9000 });
  assert.deepEqual([late.before, late.after], [resume.RESUME_PICKUP_FAILED, null]);
});

test("G972 no checkout: o CEP novo tira o aviso da retirada", () => {
  const onCEP = view.slice(view.indexOf("const onCEP = (raw: string) => {"), view.indexOf("const deliveryErrors = ()"));
  assert.match(
    onCEP,
    /if \(digits\(raw\)\.slice\(0, 8\) !== cepDigits\) \{\s*setCarriers\(null\);\s*setCarrierID\(null\);\s*setResumeNote\(\(n\) => noteAfterCEPChange\(n\)\);\s*\}/,
  );
  assert.match(onCEP, /setNotice\(null\);/, "o aviso do app já saía com o CEP");
});

// As opções da Entrega, com as regras da tela.
function option({ waits, priceBRL, quotedBRL = 0 }) {
  const free = priceBRL === 0;
  const waitPrice = waits ? { price: undefined, was: undefined } : {};
  return {
    price: free ? "GRATIS" : brl(Math.round(priceBRL * 100)),
    was: free && quotedBRL ? brl(Math.round(quotedBRL * 100)) : undefined,
    freeLine: free,
    ...waitPrice,
  };
}

test("G972 de volta à Entrega na espera do cartão: linha da G969 e PAC sem o preço do Pix", () => {
  // ACEITE-459: PAC 22,50 marcado e SEDEX 39,00, os preços do Pix, sem texto de espera.
  const waits = wait.shippingPending("ship", true, true);
  assert.equal(waits, true);
  assert.deepEqual(option({ waits, priceBRL: 22.5 }), { price: undefined, was: undefined, freeLine: false });
  assert.deepEqual(option({ waits, priceBRL: 0, quotedBRL: 22.5 }), { price: undefined, was: undefined, freeLine: true });
  // A cotação do cartão chegou: os preços do cartão, como antes.
  assert.deepEqual(option({ waits: false, priceBRL: 27.5 }), { price: brl(2750), was: undefined, freeLine: false });
  assert.deepEqual(option({ waits: false, priceBRL: 0, quotedBRL: 27.5 }), { price: "GRATIS", was: brl(2750), freeLine: true });
});

test("G972 no checkout: a linha de espera e as opções na Entrega", () => {
  const block = view.slice(view.indexOf('<div data-field="shipping">'), view.indexOf("{pickupOption && pickupAsCard"));
  assert.match(
    block,
    /^<div data-field="shipping">\s*(?:\{\}\s*)?\{shippingWaits && \(\s*<p data-espera-frete role="status" className="mb-3 text-sm text-brand-soft">\s*\{SHIPPING_PENDING_TEXT\[payment\]\}\s*<\/p>\s*\)\}/,
  );
  // A linha "frete grátis nesta compra" fica como na main (g913 confere o texto exato).
  assert.match(block, /\.\.\.\(free \? \["frete grátis nesta compra"\] : \[\]\),/);
  // O preço e o riscado de sempre, apagados por último na espera (sem tocar na linha da nota de Natal).
  assert.match(view, /const waitPrice: \{ price\?: string; was\?: string \} = shippingWaits \? \{ price: undefined, was: undefined \} : \{\};/);
  assert.match(block, /price=\{free \? "GRATIS" : brl\(cents\(s\.priceBRL\)\)\}/);
  assert.match(block, /pickMode\("ship"\);\s*\}\}\s*\{\.\.\.waitPrice\}\s*\/>/);
  assert.equal((view.match(/\{\.\.\.waitPrice\}/g) ?? []).length, 1);
  // A marca e o toque seguem como eram (o botão continua travado na espera).
  assert.match(block, /selected=\{mode === "ship" && s\.serviceID === carrierID\}/);
});

// ---------- G969, AJUSTE da Designer (rodada 7a708f1e) ----------

test("G969 AJUSTE: na espera a linha da barra de 1 andar desce em 2 linhas, sem '…'", () => {
  const cls = wait.BAR_WAIT_LINES.split(" ");
  for (const c of ["row-start-3", "line-clamp-2", "whitespace-normal", "max-[359px]:row-start-2", "max-[359px]:line-clamp-2", "max-[359px]:whitespace-normal"]) {
    assert.ok(cls.includes(c), c);
  }
  for (const c of ["truncate", "block", "whitespace-nowrap"]) {
    assert.ok(!cls.includes(c), c);
  }
});

test("G969 AJUSTE no checkout: só com shippingWaits e só na barra de 1 andar; a nota de sempre não muda", () => {
  const span = view.match(/className=\{`col-span-3 col-start-1 min-w-0 text-\[11px\] text-muted \$\{([\s\S]*?)\}`\}\s*>\s*\{shippingWaits \? SHIPPING_PENDING_TEXT\[payment\] : barNote\}/);
  assert.ok(span, "a linha da nota da barra");
  const expr = span[1];
  assert.equal(
    expr,
    'shippingWaits && !barTwoFloors ? BAR_WAIT_LINES : floors("row-start-2 line-clamp-2", "row-start-3 block truncate max-[359px]:row-start-2 max-[359px]:line-clamp-2 max-[359px]:whitespace-normal")',
  );
  const pick = new Function("shippingWaits", "barTwoFloors", "BAR_WAIT_LINES", "floors", `return (${expr});`);
  const floorsOf = (two) => (a, b) => (two ? a : b);
  const normalOne = "row-start-3 block truncate max-[359px]:row-start-2 max-[359px]:line-clamp-2 max-[359px]:whitespace-normal";
  assert.equal(pick(true, false, wait.BAR_WAIT_LINES, floorsOf(false)), wait.BAR_WAIT_LINES);
  assert.equal(pick(false, false, wait.BAR_WAIT_LINES, floorsOf(false)), normalOne);
  assert.equal(pick(true, true, wait.BAR_WAIT_LINES, floorsOf(true)), "row-start-2 line-clamp-2");
  assert.equal(pick(false, true, wait.BAR_WAIT_LINES, floorsOf(true)), "row-start-2 line-clamp-2");
  assert.equal(view.match(/BAR_WAIT_LINES/g).length, 2);
});
