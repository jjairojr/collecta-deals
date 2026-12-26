import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1154: no celular, o que recebe o foco (Tab, "Próximo" do teclado, link para dentro da página)
// para acima da barra fixa de baixo do selado, do carrinho e do checkout.
const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const estilo = ler("app/globals.css");

/** Os blocos de 1º nível do CSS, com o cabeçalho de cada um (o @media ou o seletor). */
function blocos(css) {
  const semComentario = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const lista = [];
  let nivel = 0;
  let inicio = 0;
  let cabeca = "";
  for (let i = 0; i < semComentario.length; i += 1) {
    const c = semComentario[i];
    if (c === "{") {
      if (nivel === 0) {
        cabeca = semComentario.slice(inicio, i).trim();
        inicio = i + 1;
      }
      nivel += 1;
    } else if (c === "}") {
      nivel -= 1;
      if (nivel === 0) {
        lista.push({ cabeca, corpo: semComentario.slice(inicio, i) });
        inicio = i + 1;
      }
    } else if (c === ";" && nivel === 0) {
      inicio = i + 1;
    }
  }
  return lista;
}

const REGRA =
  /body:has\(\.barra-fixa\) main :is\(\[id\], \[tabindex\], a, button, input, select, textarea\) \{\s*scroll-margin-bottom: calc\(var\(--barra-fixa\) \+ 12px\);\s*\}/;

test("G1154: a margem de baixo fica só no celular e no tablet, onde há barra fixa", () => {
  const comRegra = blocos(estilo).filter((b) => /scroll-margin-bottom/.test(b.corpo) || /scroll-margin-bottom/.test(b.cabeca));
  assert.equal(comRegra.length, 1, "uma regra só, num bloco só");
  assert.equal(comRegra[0].cabeca, "@media (max-width: 1023.98px)");
  assert.match(comRegra[0].corpo, REGRA);
  // a mesma lista de elementos da margem do topo
  const topo = estilo.match(/\.topo-fixo ~ main :is\(([^)]*)\)/)[1];
  assert.equal(comRegra[0].corpo.match(/main :is\(([^)]*)\) \{\s*scroll-margin-bottom/)[1], topo);
});

test("G1154: é margem do conteúdo, e não espaço da página", () => {
  assert.doesNotMatch(estilo.replace(/\/\*[\s\S]*?\*\//g, ""), /scroll-padding/);
});

test("G1154: as 3 barras fixas de baixo têm a classe que liga a margem", () => {
  for (const arquivo of ["components/product/BuyBar.tsx", "components/cart/CartView.tsx", "components/checkout/CheckoutView.tsx"]) {
    const barra = ler(arquivo).match(/className=(?:"([^"]*fixed inset-x-0 bottom-0[^"]*)"|\{`([^`]*fixed inset-x-0 bottom-0[^`]*)`\})/);
    assert.ok(barra, arquivo);
    const classes = barra[1] ?? barra[2];
    assert.match(classes, /(^|\s)barra-fixa(\s|$)/, arquivo);
    assert.match(classes, /(^|\s)lg:hidden(\s|$)/, arquivo);
  }
});
