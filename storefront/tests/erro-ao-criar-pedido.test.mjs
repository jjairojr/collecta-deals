import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 122, parte B: erro do servidor ao criar o pedido não vira "Sem conexão com a loja".
const { orderErrorText, replyBody } = await import("../lib/checkout.ts");
const tela = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
const GENERICO = "Não foi possível criar o pedido. Tente de novo em instantes.";

test("resposta que não é JSON vira corpo vazio, e não erro de conexão", async () => {
  // Servidor antigo (texto puro do http.Error) e página de erro da Vercel.
  assert.deepEqual(await replyBody(new Response("checkout desligado\n", { status: 503 })), {});
  assert.deepEqual(await replyBody(new Response("open /data/orders.json: permission denied", { status: 500 })), {});
  assert.deepEqual(await replyBody(new Response("<html>504</html>", { status: 504, headers: { "Content-Type": "text/html" } })), {});
  assert.deepEqual(await replyBody(new Response("", { status: 502 })), {});
  assert.deepEqual(await replyBody(new Response("null", { status: 500 })), {});
  assert.deepEqual(await replyBody(new Response('"texto"', { status: 500 })), {});
  assert.deepEqual(await replyBody(Response.json({ error: "erro_interno" }, { status: 500 })), { error: "erro_interno" });
  // Sem código, o texto é o genérico, nunca o texto interno do servidor.
  assert.equal(orderErrorText(undefined), GENERICO);
});

test("os códigos novos do servidor têm texto próprio, e nenhum promete conexão", () => {
  // Textos do Designer (lote-122.md, "Designer, textos").
  assert.equal(orderErrorText("checkout_indisponivel"), "Os pedidos pelo site estão pausados. Nada foi cobrado. Feche pelo WhatsApp ou volte depois.");
  assert.equal(orderErrorText("erro_interno"), "Não conseguimos criar o pedido. Nada foi cobrado. Tente de novo ou feche pelo WhatsApp.");
  for (const code of ["checkout_indisponivel", "erro_interno"]) {
    assert.notEqual(orderErrorText(code), GENERICO, code);
    assert.doesNotMatch(orderErrorText(code), /conexão/, code);
  }
});

test("o checkout lê o corpo sem quebrar, e só a falha do fetch diz 'Sem conexão'", () => {
  assert.match(tela, /const data = \(await replyBody\(res\)\) as CreateResponse & CheckoutError;/);
  const envio = tela.slice(tela.indexOf('const res = await fetch("/api/pedido"'), tela.indexOf("const whatsapp = () =>"));
  assert.doesNotMatch(envio, /await res\.json\(\)/);
  assert.match(envio, /\} catch \{\s*setNotice\("Sem conexão com a loja\. Tente de novo em instantes\."\);/);
});
