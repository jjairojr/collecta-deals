import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1033 (Designer, design.md "G1033"): a busca de um jogo que a loja não tem. Catálogo
// inventado: 0 item de Lorcana, 3 sleeves standard e 1 japonês em estoque. Nada do estoque
// real. A página é desenhada de verdade.
const faz = (fonte) => ({ url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true });
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "@/lib/catalog") {
      return faz("export const loadCatalog = async () => globalThis.catalogo1033;");
    }
    if (spec === "next/navigation") {
      return faz(
        "export const useRouter=()=>({push(){},refresh(){},replace(){}});" +
          "export const usePathname=()=>'/buscar';export const useSearchParams=()=>new URLSearchParams();",
      );
    }
    if (/^next\/[a-z-]+$/.test(spec) && spec !== "next/server") {
      return next(`${spec}.js`, ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) {
      return next(url, ctx);
    }
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { default: SearchPage } = await import("../app/buscar/page.tsx");
const { CartProvider } = await import("../lib/cart.tsx");
const { MISSING_GAME_TITLE } = await import("../lib/missing-game.ts");
const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");

const S = (o) => ({ kind: "single", language: "", condition: "NM", price: 10, qty: 1, set: "", ...o });
const SE = (o) => ({ kind: "sealed", set: "", price: 10, qty: 1, ...o });
const A = (o) => ({ kind: "accessory", game: "acessorios", set: "", price: 10, qty: 1, ...o });

const STANDARD = [
  A({ slug: "t-sleeve-azul", name: "Sleeve Teste Matte: Azul" }),
  A({ slug: "t-sleeve-verde", name: "Sleeve Teste Matte: Verde" }),
  A({ slug: "t-sleeve-clear", name: "Sleeve Teste Clear: Branco" }),
];
const JAPONES = A({ slug: "t-sleeve-japones", name: "Sleeve Teste Japonês: Preto" });
const DECK_BOX = A({ slug: "t-deck-box", name: "Deck Box Teste" });
const ESGOTADO = A({ slug: "t-sleeve-esgotado", name: "Sleeve Teste Matte: Rosa", qty: 0 });
const BOOSTER = SE({ slug: "t-booster-pokemon", game: "pokemon", name: "Booster Teste Pokémon" });

const base = {
  singles: [
    S({ slug: "t-pikachu", game: "pokemon", name: "Pikachu (teste)", set: "SV8", number: "57" }),
    S({ slug: "t-bulbasaur", game: "pokemon", name: "Bulbasaur (teste)", set: "SV8", number: "1" }),
    S({ slug: "t-nami", game: "onepiece", name: "Nami (teste)", set: "OP01", number: "OP01-016" }),
  ],
  sealed: [BOOSTER],
  accessories: [...STANDARD, JAPONES, DECK_BOX],
  soldOut: { singles: [], sealed: [], accessories: [ESGOTADO] },
};

const pagina = async (q, catalogo = base) => {
  globalThis.catalogo1033 = catalogo;
  const tree = await SearchPage({ searchParams: Promise.resolve({ q }) });
  return renderToStaticMarkup(createElement(CartProvider, null, tree))
    .replace(/<!-- -->/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'");
};
const texto = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const titulo = (html) => texto(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)[1]).trim();
const status = (html) => texto(html.match(/<p role="status"[^>]*>([\s\S]*?)<\/p>/)[1]).trim();
const acessorios = (html) => [...html.matchAll(/href="\/acessorio\/([^"]+)"/g)].map((m) => m[1]);

test("G1033.1: \"lorcana\" diz que a loja não tem, sem \"Confira a escrita\" e sem Pokémon", async () => {
  const html = await pagina("lorcana");
  assert.equal(titulo(html), "Ainda não temos Lorcana");
  assert.equal(status(html), "Mas o sleeve standard da loja serve nas cartas de Lorcana.");
  assert.doesNotMatch(texto(html), /Confira a escrita|Não achamos/);
  // Nem os exemplos de sempre, nem o "Em estoque agora" com o booster de Pokémon.
  assert.doesNotMatch(html, /\/buscar\?q=charizard|\/buscar\?q=booster"/);
  assert.doesNotMatch(texto(html), /Em estoque agora/);
  assert.ok(!html.includes(`/selado/${BOOSTER.slug}"`));
  // A caixa do WhatsApp com a mensagem de hoje e o "Ver por tipo" no fim, nesta ordem.
  const t = texto(html);
  const ordem = ["Ainda não temos Lorcana", "Mas o sleeve", "Sleeves que servem em Lorcana", "VER TODOS OS SLEEVES",
    "Está procurando algo específico?", "Ver por tipo"].map((s) => t.indexOf(s));
  assert.ok(ordem.every((at, i) => at >= 0 && (i === 0 || at > ordem[i - 1])), `ordem: ${ordem}`);
  assert.match(decodeURIComponent(html), /Procurei "lorcana" no site e não achei\. Vocês têm\?/);
  // Os outros nomes, com o nome curto no título.
  assert.equal(titulo(await pagina("disney lorcana")), "Ainda não temos Lorcana");
  assert.equal(titulo(await pagina("gundam")), "Ainda não temos Gundam");
  assert.equal(titulo(await pagina("magic")), "Ainda não temos Magic");
  assert.equal(status(await pagina("magic")), "Mas o sleeve standard da loja serve nas cartas de Magic.");
});

test("G1033.2: mostra os 3 sleeves standard em estoque, não o japonês, e o botão de todos", async () => {
  const html = await pagina("lorcana");
  assert.deepEqual(acessorios(html), STANDARD.map((s) => s.slug));
  const botao = html.match(/<a ([^>]*)>VER TODOS OS SLEEVES<\/a>/)[1];
  assert.match(botao, /href="\/buscar\?q=sleeve"/);
  assert.match(botao, /class="[^"]* bg-brand text-outline mt-4 w-full sm:w-auto"/);
  // Até 4: com 6 standard em estoque, saem os 4 primeiros da busca "sleeve".
  const seis = [1, 2, 3, 4, 5, 6].map((i) => A({ slug: `t-sleeve-${i}`, name: `Sleeve Teste Matte: Cor ${i}` }));
  const muitos = await pagina("lorcana", { ...base, accessories: [JAPONES, ...seis] });
  assert.equal(acessorios(muitos).length, 4);
  assert.ok(!acessorios(muitos).includes(JAPONES.slug));
  // Small e mini também saem.
  const pequenos = [A({ slug: "t-sleeve-small", name: "Sleeve Teste Small: Azul" }), A({ slug: "t-sleeve-mini", name: "Sleeve Mini Teste" })];
  const semPequenos = await pagina("gundam", { ...base, accessories: [...pequenos, ...STANDARD] });
  assert.deepEqual(acessorios(semPequenos), STANDARD.map((s) => s.slug));
});

test("G1033.3: sem sleeve standard em estoque, sem bloco e sem a frase do sleeve", async () => {
  // Só o japonês em estoque e um standard esgotado: nada de sleeve na tela.
  const html = await pagina("lorcana", { ...base, accessories: [JAPONES, DECK_BOX] });
  assert.equal(titulo(html), "Ainda não temos Lorcana");
  assert.equal(status(html), "Pergunte no WhatsApp se a loja consegue trazer.");
  assert.doesNotMatch(texto(html), /avisa se chegar|a loja avisa/);
  assert.doesNotMatch(texto(html), /sleeve standard|Sleeves que servem|VER TODOS OS SLEEVES/);
  assert.deepEqual(acessorios(html), []);
  assert.match(texto(html), /Está procurando algo específico\?/);
});

test("G1033.4: \"yugioh\" diz que o sleeve fica folgado, sem a grade", async () => {
  for (const q of ["yugioh", "yu-gi-oh", "Yu-Gi-Oh!"]) {
    const html = await pagina(q);
    assert.equal(titulo(html), "Ainda não temos Yu-Gi-Oh!", q);
    assert.equal(status(html), "As cartas de Yu-Gi-Oh! são menores, e o sleeve standard da loja fica folgado nelas.", q);
    assert.deepEqual(acessorios(html), [], q);
    assert.doesNotMatch(texto(html), /Sleeves que servem|VER TODOS OS SLEEVES|Em estoque agora|Confira a escrita/, q);
  }
});

test("G1033.5: com 1 item de Lorcana no catálogo, a busca de sempre volta", async () => {
  const ELSA = S({ slug: "t-elsa", game: "lorcana", name: "Elsa (teste)", set: "TFC", number: "42" });
  const emEstoque = { ...base, singles: [...base.singles, ELSA] };
  const esgotado = { ...base, soldOut: { ...base.soldOut, singles: [{ ...ELSA, qty: 0 }] } };
  // "lorcana" acha a carta: o resultado, ou a tela de esgotado.
  assert.match(texto(await pagina("lorcana", emEstoque)), /1 produto em estoque.*Elsa \(teste\)/);
  assert.match(texto(await pagina("lorcana", esgotado)), /esgotado agora.*Elsa \(teste\)/);
  // "booster lorcana" não acha nada, mas a loja tem Lorcana: a tela de sempre, sem o mapa.
  for (const catalogo of [emEstoque, esgotado]) {
    const html = await pagina("booster lorcana", catalogo);
    assert.equal(titulo(html), "Não achamos “booster lorcana”");
    assert.doesNotMatch(texto(html), /Ainda não temos|Sleeves que servem/);
    assert.match(texto(html), /Em estoque agora/);
  }
  // Sem Lorcana, a mesma busca diz que não tem.
  assert.equal(titulo(await pagina("booster lorcana")), "Ainda não temos Lorcana");
  // Um jogo do site com produto também segue a busca de sempre, mesmo com "magic" no termo.
  assert.doesNotMatch(texto(await pagina("pokemon xyzw")), /Ainda não temos/);
  assert.doesNotMatch(texto(await pagina("pikachu magic")), /Ainda não temos/);
  // Um esgotado com o nome do jogo: a tela de esgotado de sempre, com o "Em estoque agora".
  const folgado = A({ slug: "t-sleeve-ygo", name: "Sleeve Teste Yu-Gi-Oh! Small", qty: 0 });
  const html2 = await pagina("yugioh", { ...base, soldOut: { ...base.soldOut, accessories: [folgado] } });
  assert.match(texto(html2), /esgotado agora.*Em estoque agora/);
  assert.doesNotMatch(texto(html2), /Ainda não temos/);
});

test("G1033.6: \"charizrd\" (erro de escrita) segue \"Confira a escrita\"", async () => {
  const html = await pagina("charizrd");
  assert.equal(titulo(html), "Não achamos “charizrd”");
  assert.match(status(html), /^Confira a escrita/);
  assert.doesNotMatch(texto(html), /Ainda não temos|Sleeves que servem/);
  assert.match(texto(html), /Em estoque agora/);
});

test("G1033.7: \"sleeve lorcana\" mostra os 3 sleeves standard", async () => {
  for (const [q, nome] of [["sleeve lorcana", "Lorcana"], ["Sleeves Disney Lorcana", "Lorcana"], ["sleeves para gundam", "Gundam"], ["sleeve magic", "Magic"]]) {
    const html = await pagina(q);
    assert.equal(titulo(html), `Sleeves para ${nome}`, q);
    assert.equal(status(html), `O tamanho standard serve nas cartas de ${nome}.`, q);
    assert.deepEqual(acessorios(html), STANDARD.map((s) => s.slug), q);
    assert.doesNotMatch(texto(html), /Ainda não temos|Confira a escrita|Em estoque agora/, q);
  }
  // Todos os standard, sem o limite de 4 da outra tela.
  const seis = [1, 2, 3, 4, 5, 6].map((i) => A({ slug: `t-sleeve-${i}`, name: `Sleeve Teste Matte: Cor ${i}` }));
  assert.equal(acessorios(await pagina("sleeve lorcana", { ...base, accessories: [JAPONES, ...seis] })).length, 6);
  // Sem standard em estoque: a tela do jogo que a loja não tem.
  const sem = await pagina("sleeve lorcana", { ...base, accessories: [JAPONES, DECK_BOX] });
  assert.equal(titulo(sem), "Ainda não temos Lorcana");
  assert.equal(status(sem), "Pergunte no WhatsApp se a loja consegue trazer.");
  // "sleeve yugioh" segue a regra de hoje: 0, com a sugestão "sleeve".
  const yugioh = await pagina("sleeve yugioh");
  assert.equal(titulo(yugioh), "Não achamos “sleeve yugioh”");
  assert.match(status(yugioh), /^Confira a escrita ou busque só uma parte, como sleeve ?\.$/);
  assert.match(yugioh, /<p role="status"[^>]*>[^]*href="\/buscar\?q=sleeve"[^]*<\/p>/);
  assert.doesNotMatch(texto(yugioh), /Ainda não temos|Sleeves para/);
  // Outra palavra junto não é a busca de sleeve: fica na tela do jogo.
  assert.equal(titulo(await pagina("deck box lorcana")), "Ainda não temos Lorcana");
  assert.equal(titulo(await pagina("sleeve azul lorcana")), "Ainda não temos Lorcana");
});

test("G1033: o começo do título fica numa constante só", () => {
  assert.equal(MISSING_GAME_TITLE, "Ainda não temos");
  const raiz = fileURLToPath(new URL("..", import.meta.url));
  const achados = [];
  const anda = (dir) => {
    for (const nome of readdirSync(dir)) {
      const caminho = join(dir, nome);
      if (statSync(caminho).isDirectory()) {
        anda(caminho);
      } else if (/\.tsx?$/.test(nome) && readFileSync(caminho, "utf8").includes("não temos")) {
        achados.push(caminho.slice(raiz.length));
      }
    }
  };
  ["app", "components", "lib"].forEach((d) => anda(join(raiz, d)));
  assert.deepEqual(achados, ["lib/missing-game.ts"]);
  assert.match(readFileSync(join(raiz, "components/search/NoResults.tsx"), "utf8"), /\$\{MISSING_GAME_TITLE\} \$\{name\}/);
});

test("G1033: a frase que promete aviso não volta", async () => {
  // Ninguém guarda pedido de aviso (o "avise-me" saiu do site em 11/12). A tela sem sleeve
  // só convida a perguntar.
  const raiz = fileURLToPath(new URL("..", import.meta.url));
  const achados = [];
  const anda = (dir) => {
    for (const nome of readdirSync(dir)) {
      const caminho = join(dir, nome);
      if (statSync(caminho).isDirectory()) {
        anda(caminho);
      } else if (/\.tsx?$/.test(nome) && /avisa se chegar|Mande uma mensagem e a loja/i.test(readFileSync(caminho, "utf8"))) {
        achados.push(caminho.slice(raiz.length));
      }
    }
  };
  ["app", "components", "lib"].forEach((d) => anda(join(raiz, d)));
  assert.deepEqual(achados, []);
  for (const q of ["lorcana", "gundam", "magic", "sleeve lorcana"]) {
    const html = await pagina(q, { ...base, accessories: [JAPONES, DECK_BOX] });
    assert.equal(status(html), "Pergunte no WhatsApp se a loja consegue trazer.", q);
    assert.doesNotMatch(texto(html), /avis[ae]|se chegar/i, q);
  }
});

test("G1067: \"mtg\" é Magic, como \"magic\"", async () => {
  for (const q of ["mtg", "MTG", "booster mtg", "Mtg: The Gathering"]) {
    const html = await pagina(q);
    assert.equal(titulo(html), "Ainda não temos Magic", q);
    assert.equal(status(html), "Mas o sleeve standard da loja serve nas cartas de Magic.", q);
    assert.deepEqual(acessorios(html), STANDARD.map((s) => s.slug), q);
    assert.doesNotMatch(texto(html), /Confira a escrita|Em estoque agora/, q);
  }
  assert.match(decodeURIComponent(await pagina("mtg")), /Procurei "mtg" no site e não achei\. Vocês têm\?/);
  // "sleeve mtg" é a busca de sleeve, como "sleeve magic".
  const sleeve = await pagina("sleeve mtg");
  assert.equal(titulo(sleeve), "Sleeves para Magic");
  assert.deepEqual(acessorios(sleeve), STANDARD.map((s) => s.slug));
  // Só a palavra inteira: "mtgx" e "smtg" seguem a busca de sempre.
  for (const q of ["mtgx", "smtg"]) {
    assert.doesNotMatch(texto(await pagina(q)), /Ainda não temos|Sleeves para/, q);
  }
  // Com 1 item de Magic no catálogo, "booster mtg" volta à busca de sempre.
  const CARTA = S({ slug: "t-magic", game: "magic", name: "Carta Magic (teste)", set: "TST", number: "1" });
  const comMagic = { ...base, singles: [...base.singles, CARTA] };
  assert.doesNotMatch(texto(await pagina("booster mtg", comMagic)), /Ainda não temos/);
  // Um termo com produto também segue a busca de sempre.
  assert.doesNotMatch(texto(await pagina("pikachu mtg")), /Ainda não temos/);
});

test("G1073: o nome inteiro \"magic the gathering\" é Magic, mesmo com \"gathering\" em outro jogo", async () => {
  // Catálogo inventado: "gathering" só num selado de Pokémon, e "the" em Pokémon e One Piece.
  const comPalavras = {
    ...base,
    sealed: [
      ...base.sealed,
      SE({ slug: "t-gathering", game: "pokemon", name: "Pokémon Gathering Box Teste" }),
      SE({ slug: "t-the-best", game: "onepiece", name: "One Piece The Best Teste" }),
    ],
  };
  for (const q of ["magic the gathering", "Magic: The Gathering", "MAGIC THE GATHERING", "booster magic the gathering"]) {
    const html = await pagina(q, comPalavras);
    assert.equal(titulo(html), "Ainda não temos Magic", q);
    assert.equal(status(html), "Mas o sleeve standard da loja serve nas cartas de Magic.", q);
    assert.deepEqual(acessorios(html), STANDARD.map((s) => s.slug), q);
    assert.doesNotMatch(texto(html), /Confira a escrita|Não achamos|Em estoque agora/, q);
  }
  // "sleeve magic the gathering" é a busca de sleeve, como "sleeve magic".
  assert.equal(titulo(await pagina("sleeve magic the gathering", comPalavras)), "Sleeves para Magic");
  // Sem o nome inteiro não é Magic: "the gathering" acha o selado, e "gathering magic" não é o nome.
  const semMagic = await pagina("the gathering", comPalavras);
  assert.doesNotMatch(texto(semMagic), /Ainda não temos|Sleeves para/);
  assert.ok(semMagic.includes('/selado/t-gathering"'));
  assert.doesNotMatch(texto(await pagina("gathering magic xyz", comPalavras)), /Ainda não temos Magic/);
  // Só o nome com as palavras inteiras.
  assert.doesNotMatch(texto(await pagina("xmagic the gathering", comPalavras)), /Ainda não temos Magic/);
  assert.doesNotMatch(texto(await pagina("pokemon gathering zzz", comPalavras)), /Ainda não temos/);
  // Com 1 item de Magic no catálogo, volta à busca de sempre.
  const CARTA = S({ slug: "t-magic", game: "magic", name: "Carta Magic (teste)", set: "TST", number: "1" });
  const comMagic = { ...comPalavras, singles: [...comPalavras.singles, CARTA] };
  assert.doesNotMatch(texto(await pagina("magic the gathering", comMagic)), /Ainda não temos/);
});
