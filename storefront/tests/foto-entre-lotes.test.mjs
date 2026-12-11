import assert from "node:assert/strict";
import test from "node:test";
import "./hooks.mjs";

const VELHO = "2026-11-01T12:00:00Z";
const MEIO = "2026-11-20T12:00:00Z";
const NOVO = "2026-12-11T12:00:00Z";
const foto = (nome) => `https://exemplo.test/${nome}.jpg`;

const TIPOS = {
  sealed: { game: "pokemon", gameLabel: "Pokémon", kind: "sealed", name: "Caixa de Booster X", set: "SEALED", number: "" },
  accessories: { game: "", gameLabel: "", kind: "accessory", name: "Fichário X", set: "ACESSORIO", number: "" },
  singles: { game: "onepiece", gameLabel: "One Piece", kind: undefined, name: "Carta X", set: "OP01", number: "OP01-001", condition: "NM" },
};
const lote = (tipo, addedAt, extra) => ({
  ...TIPOS[tipo], sku: `${tipo}-x`, slug: `${tipo}-x`, qty: 2, askBRL: 100, cardBRL: 115, askUSD: 0, addedAt, ...extra,
});

process.env.STOREFRONT_API = "https://api.exemplo.test";
const { loadCatalog } = await import("../lib/catalog.ts");

async function junta(tipo, ...items) {
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ fxRate: 5, count: items.length, items, soldOut: [], kits: [] }), {
      headers: { "content-type": "application/json" },
    });
  const lista = (await loadCatalog())[tipo];
  assert.equal(lista.length, 1, "um produto só");
  return lista[0];
}

// A ordem em que o servidor manda os lotes não pode mudar a resposta.
async function nasDuasOrdens(tipo, a, b, confere) {
  confere(await junta(tipo, a, b));
  confere(await junta(tipo, b, a));
}

for (const tipo of Object.keys(TIPOS)) {
  test(`${tipo}: lote novo sem foto não apaga a foto que já estava no ar`, async () => {
    await nasDuasOrdens(tipo, lote(tipo, NOVO), lote(tipo, VELHO, { imageURL: foto("velha") }), (p) => {
      assert.equal(p.imageURL, foto("velha"));
      assert.equal(p.qty, 4);
    });
  });

  test(`${tipo}: lote novo com foto, vale a dele`, async () => {
    await nasDuasOrdens(tipo, lote(tipo, NOVO, { imageURL: foto("nova") }), lote(tipo, VELHO, { imageURL: foto("velha") }), (p) =>
      assert.equal(p.imageURL, foto("nova")),
    );
  });

  test(`${tipo}: os dois sem foto, continua como hoje`, async () => {
    await nasDuasOrdens(tipo, lote(tipo, NOVO), lote(tipo, VELHO), (p) => {
      if (tipo === "singles") {
        assert.match(p.imageURL, /^\/img\?/, "a carta usa a arte do catálogo");
      } else {
        assert.equal(p.imageURL, undefined);
      }
    });
  });
}

test("três lotes: o mais novo sem foto, vale a mais nova das outras", async () => {
  const p = await junta(
    "sealed",
    lote("sealed", VELHO, { imageURL: foto("velha") }),
    lote("sealed", NOVO),
    lote("sealed", MEIO, { imageURL: foto("meio") }),
  );
  assert.equal(p.imageURL, foto("meio"));
});

test("lote sem data de entrada não passa na frente de um com data", async () => {
  await nasDuasOrdens("sealed", lote("sealed", undefined, { imageURL: foto("sem-data") }), lote("sealed", VELHO, { imageURL: foto("velha") }), (p) =>
    assert.equal(p.imageURL, foto("velha")),
  );
});

test("preço menor e maior data de envio entre lotes não mudam", async () => {
  await nasDuasOrdens(
    "sealed",
    lote("sealed", NOVO, { askBRL: 650, cardBRL: 750, shipsFrom: "2027-01-20" }),
    lote("sealed", VELHO, { askBRL: 600, cardBRL: 700, shipsFrom: "2026-12-20", imageURL: foto("velha") }),
    (p) => {
      assert.equal(p.price, 60000);
      assert.equal(p.cardPrice, 70000);
      assert.equal(p.shipsFrom, "2027-01-20");
      assert.equal(p.addedAt, NOVO);
      assert.equal(p.imageURL, foto("velha"));
    },
  );
});
