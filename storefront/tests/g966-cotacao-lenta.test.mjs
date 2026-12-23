import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G966 (gaps.md G966; design.md, "G966 · textos e comportamento propostos"):
// 1. A cotação por CEP lenta não prende o CONTINUAR sem limite: aos 5 s a linha troca para
//    "O frete está demorando." + TENTAR DE NOVO e o botão solta. A resposta que chega depois
//    mostra as opções sem nada marcado. O topo não repete a linha.
// 2. O aviso "Não conseguimos cotar o frete agora." da volta some quando a cotação do mesmo CEP chega.
// 3. Rascunho com retirada que responde tarde: texto da retirada aos 5 s; a retirada volta marcada
//    se a pessoa não tocou em nada, senão a resposta fica de fora.
// Preço e frete não mudam: nada aqui calcula valor.

const resume = await import("../lib/checkout-resume.ts");
const wait = await import("../lib/quote-wait.ts");
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const view = code(read("components/checkout/CheckoutView.tsx"));

// Relógio de mentira: guarda os timers e anda no tempo pedido, um passo de cada vez.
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
    // Agenda algo de fora (a resposta do servidor, um toque) para um instante.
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
    pending: () => timers.size,
  };
}

// A cotação por CEP do checkout, com as mesmas regras do efeito: começa, liga o relógio de 5 s,
// e a resposta só vale para a cotação que ainda está no ar. `answers` diz em quantos ms cada
// tentativa responde (null = nunca) e se dá certo.
function shipScreen(clock, answers) {
  const s = { quoting: false, slow: false, carriers: null, carrierID: null, error: false, tries: 0 };
  let stop = () => {};
  let cancel = () => {};
  const start = () => {
    cancel();
    stop();
    const attempt = answers[s.tries] ?? answers[answers.length - 1];
    s.tries += 1;
    let cancelled = false;
    cancel = () => {
      cancelled = true;
    };
    s.quoting = true;
    s.error = false;
    s.slow = false;
    stop = wait.quoteSlowGuard(
      () => {
        if (!cancelled) {
          s.slow = true;
        }
      },
      undefined,
      clock.timers,
    );
    if (attempt.ms !== null) {
      clock.at(clock.now + attempt.ms, () => {
        if (cancelled) {
          return;
        }
        if (attempt.ok) {
          s.carriers = [{ serviceID: 1 }, { serviceID: 2 }];
          s.carrierID = s.carriers.some((c) => c.serviceID === s.carrierID) ? s.carrierID : null;
        } else {
          s.carriers = [];
          s.error = true;
        }
        stop();
        s.quoting = false;
        s.slow = false;
      });
    }
  };
  const view = () => {
    const slowShown = s.slow && !s.carriers?.length;
    return {
      locked: wait.shipLocked(s.quoting, slowShown, "ship"),
      line: s.quoting && slowShown ? wait.QUOTE_SLOW_TEXT : s.quoting || !s.carriers ? "CALCULANDO FRETE..." : s.error ? "erro" : "opções",
      carrierID: s.carrierID,
    };
  };
  return { s, start, retry: start, view };
}

test("G966 textos: exatamente os da Designer", () => {
  assert.equal(wait.QUOTE_SLOW_TEXT, "O frete está demorando.");
  assert.equal(resume.RESUME_PICKUP_FAILED, 'Não conseguimos carregar a retirada agora. Toque em "Retire na loja, grátis" de novo.');
  // Os aprovados antes continuam iguais.
  assert.equal(resume.RESUME_BACK, "Voltamos de onde você parou.");
  assert.equal(resume.RESUME_QUOTE_FAILED, "Não conseguimos cotar o frete agora. Tente de novo em instantes.");
  // O botão da linha é o TENTAR DE NOVO de hoje.
  assert.match(view, /function RetryNote\([\s\S]*?TENTAR DE NOVO/);
});

test("G966 relógio: 5 s, dispara uma vez, e o desliga cancela", () => {
  assert.equal(wait.QUOTE_SLOW_MS, 5000);
  let clock = fakeClock();
  let fired = 0;
  wait.quoteSlowGuard(() => fired++, undefined, clock.timers);
  clock.run(4999);
  assert.equal(fired, 0, "antes dos 5 s segue CALCULANDO");
  clock.run(5000);
  assert.equal(fired, 1, "aos 5 s fica lenta");
  clock.run(60_000);
  assert.equal(fired, 1);
  clock = fakeClock();
  const stop = wait.quoteSlowGuard(() => fired++, undefined, clock.timers);
  clock.run(300);
  stop();
  clock.run(60_000);
  assert.equal(fired, 1);
  assert.equal(clock.pending(), 0);
});

test("G966 trava: só no envio, só até a cotação ficar lenta", () => {
  assert.equal(wait.shipLocked(true, false, "ship"), true);
  assert.equal(wait.shipLocked(true, true, "ship"), false);
  assert.equal(wait.shipLocked(false, false, "ship"), false);
  assert.equal(wait.shipLocked(false, true, "ship"), false);
  for (const m of ["pickup", "join", "vault"]) {
    assert.equal(wait.shipLocked(true, false, m), false, m);
  }
});

test("G966 cotação de 7 s: trava até 5 s, linha de espera, opções aos 7 s sem nada marcado", () => {
  const clock = fakeClock();
  const q = shipScreen(clock, [{ ms: 7000, ok: true }]);
  q.start();
  clock.run(4999);
  assert.deepEqual(q.view(), { locked: true, line: "CALCULANDO FRETE...", carrierID: null });
  clock.run(5000);
  assert.deepEqual(q.view(), { locked: false, line: "O frete está demorando.", carrierID: null });
  clock.run(6999);
  assert.equal(q.view().locked, false);
  clock.run(7000);
  assert.deepEqual(q.view(), { locked: false, line: "opções", carrierID: null });
  assert.equal(clock.pending(), 0);
});

test("G966 cotação de 20 s: o botão fica livre dos 5 s aos 20 s, não 18,4 s preso", () => {
  const clock = fakeClock();
  const q = shipScreen(clock, [{ ms: 20_000, ok: true }]);
  q.start();
  let lockedMs = 0;
  for (let t = 1; t <= 20_000; t++) {
    clock.run(t);
    if (q.view().locked) {
      lockedMs++;
    }
  }
  assert.equal(lockedMs, 4999, "preso só até os 5 s");
  assert.deepEqual(q.view(), { locked: false, line: "opções", carrierID: null });
});

test("G966 cotação que nunca volta: livre aos 5 s e a linha fica com TENTAR DE NOVO", () => {
  const clock = fakeClock();
  const q = shipScreen(clock, [{ ms: null }]);
  q.start();
  clock.run(60_000);
  assert.deepEqual(q.view(), { locked: false, line: "O frete está demorando.", carrierID: null });
});

test("G966 TENTAR DE NOVO tocado antes da resposta: nova cotação, novo relógio, a velha fica de fora", () => {
  const clock = fakeClock();
  const q = shipScreen(clock, [{ ms: 20_000, ok: false }, { ms: 3000, ok: true }]);
  q.start();
  clock.at(6000, () => q.retry());
  clock.run(6000);
  assert.deepEqual(q.view(), { locked: true, line: "CALCULANDO FRETE...", carrierID: null }, "recomeça a contar");
  clock.run(9000);
  assert.deepEqual(q.view(), { locked: false, line: "opções", carrierID: null });
  // A resposta da 1ª (erro aos 20 s) não troca nada.
  clock.run(25_000);
  assert.deepEqual(q.view(), { locked: false, line: "opções", carrierID: null });
  // Tocado de novo com a 2ª lenta também: livre outra vez 5 s depois do toque.
  const c2 = fakeClock();
  const q2 = shipScreen(c2, [{ ms: null }, { ms: null }]);
  q2.start();
  c2.at(6000, () => q2.retry());
  c2.run(10_999);
  assert.equal(q2.view().locked, true);
  c2.run(11_000);
  assert.deepEqual(q2.view(), { locked: false, line: "O frete está demorando.", carrierID: null });
});

test("G966 fim da volta: 'slow' sem aviso no topo; retirada com o texto da retirada", () => {
  const ship = { source: "local", mode: "ship", cep: "01310100", wanted: 3, step: 3, reached: 3 };
  const slow = resume.resumeEnding(ship, "slow", null);
  assert.deepEqual(
    [slow.back, slow.opens, slow.reached, slow.toShip, slow.text, slow.appNotice],
    [false, 1, 1, false, null, null],
  );
  const appSlow = resume.resumeEnding({ ...ship, source: "app" }, "slow", null);
  assert.deepEqual([appSlow.text, appSlow.appNotice, appSlow.reached], [null, null, 3]);
  const pickup = { ...ship, mode: "pickup", cep: "", wanted: 0 };
  const pf = resume.resumeEnding(pickup, "failed", null);
  assert.deepEqual([pf.text, pf.appNotice, pf.toShip, pf.opens], [resume.RESUME_PICKUP_FAILED, resume.RESUME_PICKUP_FAILED, true, 1]);
  assert.equal(resume.resumeEnding({ ...pickup, source: "app" }, "failed", null).appNotice, resume.RESUME_PICKUP_FAILED);
  // Envio, juntar e cofre seguem com o aviso de antes.
  for (const mode of ["ship", "join", "vault"]) {
    const e = resume.resumeEnding({ ...ship, mode }, "failed", null);
    assert.deepEqual([e.text, e.appNotice], [resume.RESUME_QUOTE_FAILED, resume.RESUME_QUOTE_FAILED], mode);
  }
  // A retirada que voltou continua com "Voltamos de onde você parou." no passo guardado.
  const back = resume.resumeEnding(pickup, "local", null);
  assert.deepEqual([back.text, back.opens, back.reached, back.back], [resume.RESUME_BACK, 3, 3, true]);
});

test("G966 saída dos 5 s: cotação por CEP no ar vira 'slow'; o resto segue 'failed'", () => {
  assert.equal(resume.giveUpOutcome("ship", true), "slow");
  assert.equal(resume.giveUpOutcome("ship", false), "failed");
  // G970: a retirada ainda no ar também espera sem erro (ver g969-971-checkout.test.mjs).
  assert.equal(resume.giveUpOutcome("pickup", true), "slow");
  assert.equal(resume.giveUpOutcome("pickup", false), "slow");
  for (const m of ["join", "vault"]) {
    assert.equal(resume.giveUpOutcome(m, true), "failed", m);
    assert.equal(resume.giveUpOutcome(m, false), "failed", m);
  }
});

test("G966 retirada tardia: só volta sem toque, sem CEP novo e sem outra escolha", () => {
  const ok = { touched: false, mode: "ship", cepNow: "", cepThen: "", carrierID: null };
  assert.equal(resume.latePickupTakes(ok), true);
  assert.equal(resume.latePickupTakes({ ...ok, touched: true }), false, "tocou na tela");
  assert.equal(resume.latePickupTakes({ ...ok, cepNow: "01310100" }), false, "digitou CEP");
  assert.equal(resume.latePickupTakes({ ...ok, mode: "join" }), false, "escolheu outra coisa");
  assert.equal(resume.latePickupTakes({ ...ok, carrierID: 3 }), false, "marcou um frete");
  // O rascunho de retirada que já tinha CEP: o mesmo CEP não conta como digitado.
  assert.equal(resume.latePickupTakes({ ...ok, cepNow: "01310100", cepThen: "01310100" }), true);
});

test("G966 aviso de falha: sai só com a cotação do mesmo CEP", () => {
  assert.equal(wait.quoteClearsFailed("01310100", "01310100"), true);
  assert.equal(wait.quoteClearsFailed("01310100", "74000000"), false);
  assert.equal(wait.quoteClearsFailed(null, "01310100"), false);
  assert.equal(wait.quoteClearsFailed("", ""), false);
});

// A volta de ponta a ponta no relógio, só com as funções puras: o que o checkout mostra.
function resumeRun({ mode, cep, wanted, answerAt, touchAt = null, typeCEPAt = null, pickupFails = false }) {
  const clock = fakeClock();
  const r = { source: "local", mode, cep, wanted, step: 3, reached: 3 };
  const screen = { mode, step: null, note: undefined, cep, carrierID: null, quoting: mode === "ship" && cep !== "" };
  let ended = false;
  let late = null;
  let touched = false;
  const end = (outcome) => {
    const e = resume.resumeEnding(r, outcome, null);
    if (e.toShip) {
      screen.mode = "ship";
    }
    screen.step = e.opens;
    screen.note = e.text;
  };
  resume.resumeGuard(
    () => {
      if (ended) {
        return;
      }
      ended = true;
      if (r.mode === "pickup") {
        late = r;
      }
      end(resume.giveUpOutcome(r.mode, screen.quoting));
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
  if (typeCEPAt !== null) {
    clock.at(typeCEPAt, () => {
      touched = true;
      late = null;
      screen.cep = "74000000";
    });
  }
  const pickup = () => resume.localOutcome(pickupFails ? null : { serviceID: -1 }, pickupFails);
  clock.at(answerAt, () => {
    screen.quoting = false;
    if (!ended) {
      ended = true;
      end(mode === "pickup" ? pickup() : resume.shippingOutcome(wanted, false, [{ serviceID: wanted }]));
      return;
    }
    // G970: a resposta tardia termina a volta como se fosse na hora, se a pessoa não mexeu.
    if (late && resume.latePickupTakes({ touched, mode: screen.mode, cepNow: screen.cep, cepThen: late.cep, carrierID: screen.carrierID })) {
      late = null;
      const outcome = pickup();
      if (outcome === "local") {
        screen.mode = "pickup";
      }
      end(outcome);
    }
  });
  const at = (t) => {
    clock.run(t);
    return { ...screen };
  };
  return { at };
}

test("G966 volta com envio e cotação de 7 s: sem aviso no topo, Entrega, opções sem marca", () => {
  const s = resumeRun({ mode: "ship", cep: "01310100", wanted: 3, answerAt: 7000 });
  assert.equal(s.at(4999).step, null, "ainda decidindo");
  const five = s.at(5000);
  assert.deepEqual([five.step, five.note], [1, null], "um aviso só, perto do CEP");
  const seven = s.at(7000);
  assert.deepEqual([seven.step, seven.note, seven.carrierID], [1, null, null]);
});

test("G966 volta com envio e cotação de 20 s: o mesmo, sem nada no topo até o fim", () => {
  const s = resumeRun({ mode: "ship", cep: "01310100", wanted: 3, answerAt: 20_000 });
  for (const t of [5000, 12_000, 20_000]) {
    const v = s.at(t);
    assert.deepEqual([v.step, v.note, v.carrierID], [1, null, null], String(t));
  }
});

test("G966 volta com retirada de 7 s, sem mexer: a retirada volta marcada com 'Voltamos'", () => {
  const s = resumeRun({ mode: "pickup", cep: "", wanted: 0, answerAt: 7000 });
  const five = s.at(5000);
  // G970: aos 5 s, Entrega sem erro (antes: RESUME_PICKUP_FAILED, que sumia aos 7 s).
  assert.deepEqual([five.mode, five.step, five.note], ["ship", 1, null]);
  const seven = s.at(7000);
  assert.deepEqual([seven.mode, seven.step, seven.note], ["pickup", 3, resume.RESUME_BACK]);
});

test("G966 volta com retirada de 7 s, mexendo: a resposta fica de fora", () => {
  for (const touch of [{ touchAt: 6000 }, { typeCEPAt: 5500 }, { touchAt: 2000 }]) {
    const s = resumeRun({ mode: "pickup", cep: "", wanted: 0, answerAt: 7000, ...touch });
    const seven = s.at(7000);
    assert.deepEqual([seven.mode, seven.step, seven.note], ["ship", 1, null], JSON.stringify(touch));
  }
});

test("G966 volta a tempo segue igual à #409", () => {
  const ship = resumeRun({ mode: "ship", cep: "01310100", wanted: 3, answerAt: 158 }).at(10_000);
  assert.deepEqual([ship.step, ship.note], [3, resume.resumeShippingNote(null)]);
  const pickup = resumeRun({ mode: "pickup", cep: "", wanted: 0, answerAt: 300 }).at(10_000);
  assert.deepEqual([pickup.mode, pickup.step, pickup.note], ["pickup", 3, resume.RESUME_BACK]);
});

test("G966 no checkout: o relógio de 5 s acompanha cada cotação por CEP", () => {
  const effect = view.slice(view.indexOf("const run = ++carrierRun.current;"), view.indexOf("}, [joining, hasCEP, cepDigits, payloadLines, payment, quoteTries, cap]);"));
  assert.match(effect, /setQuoting\(true\);\s*setQuoteError\(false\);\s*setQuoteSlow\(false\);/);
  assert.match(effect, /const stopSlow = quoteSlowGuard\(\(\) => \{\s*if \(!cancelled\) \{\s*setQuoteSlow\(true\);\s*\}\s*\}\);/);
  assert.match(effect, /\.finally\(\(\) => \{\s*stopSlow\(\);\s*if \(!cancelled\) \{\s*setQuoting\(false\);\s*setQuoteSlow\(false\);\s*\}\s*\}\);/);
  assert.match(effect, /return \(\) => \{\s*cancelled = true;\s*stopSlow\(\);\s*\};/);
  assert.equal((view.match(/quoteSlowGuard\(/g) ?? []).length, 1);
  // Sem CEP ou com "juntar": nada de linha de espera.
  assert.match(view, /setQuoting\(false\);\s*setQuoteSlow\(false\);\s*return;\s*\}\s*const key = quoteKey\(cepDigits, payloadLines\);/);
  // G977: a cotação reaproveitada sai antes do relógio; as outras ligam o relógio como antes.
  assert.match(view, /triesQuoted\.current = quoteTries;[^]*?let cancelled = false;\s*const run = \+\+carrierRun\.current;/);
});

test("G966 no checkout: o CONTINUAR e a linha de espera", () => {
  assert.match(view, /const slowShown = quoteSlow && !carriers\?\.length;/);
  assert.match(view, /const actionDisabled = submitting \|\| !resumeReady \|\| shipLocked\(quoting, slowShown, mode\);/);
  assert.match(
    view,
    /\{quoting && slowShown \? \(\s*<RetryNote onRetry=\{retryQuote\}>\{QUOTE_SLOW_TEXT\}<\/RetryNote>\s*\) : quoting \|\| !carriers \? \(\s*<p className="font-pixel text-\[9px\] text-brand-soft animate-blink">CALCULANDO FRETE\.\.\.<\/p>/,
  );
  // TENTAR DE NOVO começa outra cotação (e outro relógio).
  assert.match(view, /const retryQuote = \(\) => \{\s*setNotice\(null\);\s*setQuoteTries\(\(n\) => n \+ 1\);\s*\};/);
});

test("G966 no checkout: o aviso de falha da volta sai com a cotação do mesmo CEP", () => {
  assert.match(
    view,
    /setCarrierDone\(run\);\s*if \(quoteClearsFailed\(failedCEP\.current, cepDigits\)\) \{\s*failedCEP\.current = null;\s*setResumeNote\(\(n\) => \(n\?\.text === RESUME_QUOTE_FAILED \? null : n\)\);\s*setNotice\(\(n\) => \(n === RESUME_QUOTE_FAILED \? null : n\)\);\s*\}/,
  );
  assert.match(view, /failedCEP\.current = outcome === "failed" && r\.mode === "ship" \? r\.cep : null;/);
  assert.match(view, /setResumeNote\(end\.text \? \{ step: end\.opens, text: end\.text \} : null\);/);
});

test("G966 no checkout: a retirada tardia espera sem toque e não conta a volta duas vezes", () => {
  assert.match(view, /const quotingNow = useRef\(false\);\s*quotingNow\.current = quoting;/);
  assert.match(view, /if \(r\.mode === "pickup"\) \{\s*latePickup\.current = r;\s*\}\s*endRestore\(r, giveUpOutcome\(r\.mode, quotingNow\.current\), null\);/);
  assert.match(
    view,
    /const mark = \(\) => \{\s*touched\.current = true;\s*latePickup\.current = null;\s*\};\s*const events = \["pointerdown", "keydown", "input"\] as const;\s*for \(const ev of events\) \{\s*window\.addEventListener\(ev, mark, true\);/,
  );
  assert.match(
    view,
    /const r = latePickup\.current;\s*if \(!r \|\| !freshQuote\(localRun\.current, r\.localAfter, localDone\)\) \{\s*return;\s*\}\s*latePickup\.current = null;\s*if \(!latePickupTakes\(\{ touched: touched\.current, mode, cepNow: cepDigits, cepThen: r\.cep, carrierID \}\)\) \{\s*return;\s*\}\s*const outcome = localOutcome\(pickupOption, localError\);\s*if \(outcome === "local"\) \{\s*setMode\("pickup"\);\s*\}\s*endRestore\(r, outcome, null, true\);/,
  );
  assert.match(view, /if \(!late\) \{\s*trackCheckoutResume\(/);
});
