import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./hooks.mjs";

// G539 (lote 167, CEO 13/12): a regra da loja toda vai no Organization para o Google
// (hasShippingService): grátis a partir do mínimo, na opção mais barata, sem teto, Brasil.
// O que o Google pede (developers.google.com/search/docs/appearance/structured-data/shipping-policy):
// ShippingService com shippingConditions; destino DefinedRegion; orderValue com minValue e moeda;
// shippingRate 0 para frete grátis. O vocabulário foi conferido com o schema-dts 2.1.0 (tipos do
// schema.org) no PR; este teste trava a forma.
const { organizationJsonLd, shippingService, shippingDetails } = await import("../lib/seo.ts");

test("com mínimo no servidor: hasShippingService com a regra", () => {
  const org = organizationJsonLd(300);
  const s = org.hasShippingService;
  assert.equal(s["@type"], "ShippingService");
  assert.equal(s.fulfillmentType, "https://schema.org/FulfillmentTypeDelivery");
  assert.deepEqual(s.handlingTime, {
    "@type": "ServicePeriod",
    duration: { "@type": "QuantitativeValue", minValue: 0, maxValue: 2, unitCode: "DAY" },
  });
  assert.deepEqual(s.shippingConditions, {
    "@type": "ShippingConditions",
    shippingDestination: { "@type": "DefinedRegion", addressCountry: "BR" },
    orderValue: { "@type": "MonetaryAmount", minValue: 300, currency: "BRL" },
    shippingRate: { "@type": "MonetaryAmount", value: 0, currency: "BRL" },
  });
  // Sem teto: nenhum maxValue no valor do pedido.
  assert.equal("maxValue" in s.shippingConditions.orderValue, false);
  // Lote 167 (G547): começa pela frase única.
  assert.equal(
    s.description,
    "Frete grátis na opção mais barata em compras a partir de R$\u00a0300 (valor no Pix). As outras opções e as compras abaixo do mínimo pagam o frete calculado pelo CEP no checkout.",
  );
  assert.doesNotMatch(s.description, /—/);
  // O resto do Organization não muda.
  assert.equal(org["@type"], "Organization");
  assert.ok(org.hasMerchantReturnPolicy);
});

test("sem mínimo no servidor: sem regra inventada", () => {
  assert.equal(shippingService(0), undefined);
  assert.equal("hasShippingService" in organizationJsonLd(0), false);
  assert.equal("hasShippingService" in organizationJsonLd(), false);
});

test("o layout passa o mínimo do servidor; produto abaixo do mínimo segue sem shippingDetails", () => {
  const layout = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
  // G1069: o bloco do layout ganhou id fixo; o mínimo segue vindo do servidor.
  assert.match(layout, /text=\{jsonLdText\(organizationJsonLd\(catalog\.freeShippingMinBRL\)\)\} \/>/);
  assert.equal(shippingDetails(29999, 300), undefined);
  assert.equal(shippingDetails(30000, 300).shippingRate.value, 0);
});
