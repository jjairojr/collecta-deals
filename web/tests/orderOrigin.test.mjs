import assert from "node:assert/strict";
import { test } from "node:test";
import { originRows, originSummary } from "../src/orderOrigin.ts";

test("pedido antigo, sem origem gravada", () => {
  assert.match(originSummary({}), /^Sem registro/);
  assert.deepEqual(originRows({}), []);
});

test("link com utm: resumo com fonte, meio e campanha", () => {
  const o = {
    origin: {
      utmSource: "facebook",
      utmMedium: "paid_social",
      utmCampaign: "lote-a",
      utmContent: "video 1",
      fbclid: "IwAR0abc",
      referrer: "l.instagram.com",
      landedAt: "2026-12-13T20:20:00Z",
    },
  };
  assert.equal(originSummary(o), "facebook / paid_social / lote-a");
  assert.deepEqual(originRows(o), [
    { label: "utm_source", value: "facebook" },
    { label: "utm_medium", value: "paid_social" },
    { label: "utm_campaign", value: "lote-a" },
    { label: "utm_content", value: "video 1" },
    { label: "Site de origem", value: "l.instagram.com" },
    // O id do clique não aparece: só se tem.
    { label: "Clique Meta (fbclid)", value: "sim" },
  ]);
});

test("sem utm: clique de anúncio, site de origem ou direto", () => {
  assert.equal(originSummary({ origin: { fbclid: "x", referrer: "m.facebook.com" } }), "Clique no Meta (sem utm)");
  assert.equal(originSummary({ origin: { gclid: "x" } }), "Clique no Google Ads (sem utm)");
  assert.equal(originSummary({ origin: { referrer: "www.google.com" } }), "Veio de www.google.com");
  assert.match(originSummary({ origin: { landedAt: "2026-12-13T20:20:00Z" } }), /^Direto/);
});
