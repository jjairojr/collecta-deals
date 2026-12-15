import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 201: a tela do CEP recusado, quando a cotação volta sem nenhuma transportadora.
const { CHECK_CEP, NO_CARRIER_NOTICE } = await import("../lib/checkout-address.ts");
const view = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");

test("G652: a mensagem e o aviso do CONTINUAR dizem a mesma ação", () => {
  assert.equal(CHECK_CEP, "Confira os 8 números e digite de novo.");
  assert.equal(NO_CARRIER_NOTICE, "Não achamos frete para esse CEP. Confira os 8 números e digite de novo.");
  assert.match(view, /Não achamos frete para o CEP <strong>\{address\.cep\}<\/strong>\. \{CHECK_CEP\}/);
  assert.match(view, /\{ field: "cep", notice: NO_CARRIER_NOTICE \}/);
  assert.match(
    view,
    /Se o CEP estiver certo,\{" "\}\s*\{pickupOption \? "retire na loja em Goiânia ou fale com a gente\." : "fale com a gente\."\}/,
  );
  assert.ok(!/Confira se ele está certo|Se estiver,|CEP não existe/.test(view));
});
