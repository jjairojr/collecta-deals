// G832: o contador de avaliações não relê com a aba escondida e volta a ler ao reaparecer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { watchLowReviews, POLL_MS, GAP_MS } from "../src/lowReviewsPoll.ts";

function fake(state = "visible") {
  const doc = { visibilityState: state, on: {}, addEventListener(t, f) { this.on[t] = f; }, removeEventListener(t, f) { if (this.on[t] === f) delete this.on[t]; } };
  const win = {
    on: {}, timers: new Map(), next: 1,
    addEventListener(t, f) { this.on[t] = f; },
    removeEventListener(t, f) { if (this.on[t] === f) delete this.on[t]; },
    setInterval(f, ms) { const id = this.next++; this.timers.set(id, { f, ms }); return id; },
    clearInterval(id) { this.timers.delete(id); },
    tick() { for (const { f } of this.timers.values()) f(); },
  };
  let t = 1_000_000;
  const clock = { now: () => t, add: (ms) => { t += ms; } };
  return { doc, win, clock };
}

test("aba à vista: lê ao abrir e a cada minuto", () => {
  const { doc, win, clock } = fake();
  let n = 0;
  watchLowReviews(() => n++, doc, win, clock.now);
  assert.equal(n, 1);
  assert.equal([...win.timers.values()][0].ms, POLL_MS);
  clock.add(POLL_MS); win.tick();
  clock.add(POLL_MS); win.tick();
  assert.equal(n, 3);
});

test("aba escondida: o relógio passa e ninguém lê", () => {
  const { doc, win, clock } = fake();
  let n = 0;
  watchLowReviews(() => n++, doc, win, clock.now);
  doc.visibilityState = "hidden";
  doc.on.visibilitychange();
  for (let i = 0; i < 60; i++) { clock.add(POLL_MS); win.tick(); }
  assert.equal(n, 1);
});

test("aba aberta já escondida: não lê até aparecer", () => {
  const { doc, win, clock } = fake("hidden");
  let n = 0;
  watchLowReviews(() => n++, doc, win, clock.now);
  clock.add(POLL_MS); win.tick();
  assert.equal(n, 0);
  doc.visibilityState = "visible";
  doc.on.visibilitychange();
  assert.equal(n, 1);
});

test("a aba reaparece: lê na hora, uma vez só mesmo com o foco junto", () => {
  const { doc, win, clock } = fake();
  let n = 0;
  watchLowReviews(() => n++, doc, win, clock.now);
  doc.visibilityState = "hidden";
  clock.add(10 * POLL_MS); win.tick();
  doc.visibilityState = "visible";
  doc.on.visibilitychange();
  win.on.focus();
  assert.equal(n, 2);
  clock.add(GAP_MS); win.on.focus();
  assert.equal(n, 3);
});

test("desligar tira o relógio e os ouvintes", () => {
  const { doc, win, clock } = fake();
  const stop = watchLowReviews(() => {}, doc, win, clock.now);
  stop();
  assert.equal(win.timers.size, 0);
  assert.deepEqual(Object.keys(doc.on), []);
  assert.deepEqual(Object.keys(win.on), []);
});
