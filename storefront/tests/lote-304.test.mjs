import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./hooks.mjs";

// Lote 304: G1010 (o que vem, curto), G1012 (foto da Liga mais perto no celular) e
// G1003 ("Prefere 1 pacote?" na booster box 30 anos JP).
const { contentsTexts, shortContentsOf, SHORT_CONTENTS_MAX, NO_BOOSTER } = await import("../lib/sealed-guide.ts");
const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const pagina = ler("components/product/SealedDetailView.tsx");
const card = ler("components/SealedCard.tsx");
const catalogo = ler("lib/catalog.ts");

// As 47 linhas "text:" da tabela de 23/12 (46 textos diferentes: o GEM Pack de 18 pacotes
// aparece duas vezes), cada uma com a linha curta que a regra tira dela. null: sem linha.
const TABELA = [
  ["1 pacote de booster com 6 cartas, sem carta promocional.", "1 pacote"],
  ["36 pacotes de booster da coleção na caixa display lacrada.", "36 pacotes"],
  ["9 pacotes de booster, 1 carta promocional, sleeves, cartas de energia, dados e marcadores, numa caixa que serve de organizador.", "9 pacotes + 1 carta promo"],
  ["18 pacotes de booster da coleção numa só embalagem, sem acessórios.", "18 pacotes"],
  ["3 pacotes de booster e 1 carta promocional.", "3 pacotes + 1 carta promo"],
  ["4 pacotes de booster e 1 carta promocional.", "4 pacotes + 1 carta promo"],
  ["Caixa lacrada com 15 pacotes de 4 cartas, todas foil (60 cartas), em chinês simplificado.", "15 pacotes"],
  ["Caixa lacrada com 18 pacotes de 4 cartas, todas foil (72 cartas), em chinês simplificado.", "18 pacotes"],
  ["Caixa lacrada com pacotes de 4 cartas, todas foil, em chinês simplificado.", null],
  ["Não traz pacotes de booster. Vem com 1 carta promocional foil do Pikachu de Hiroshima, 1 caixa para cartas, 64 sleeves e 1 deck case, em japonês.", "1 carta promo, sem pacotes"],
  ["Não traz pacotes de booster. Vem com 1 carta promocional foil do Pikachu de Tohoku, 1 caixa para cartas, 64 sleeves e 1 deck case, em japonês.", "1 carta promo, sem pacotes"],
  ["3 pacotes de cartas da coleção de 30 anos, com 6 cartas sortidas em cada; 1 carta foil Greninja ex; 1 porta-carta temático em forma de chaveiro. Cartas em chinês.", "3 pacotes"],
  ["3 pacotes de cartas da coleção de 30 anos, com 6 cartas sortidas em cada; 1 carta foil Sylveon ex; 1 porta-carta temático em forma de chaveiro. Cartas em chinês.", "3 pacotes"],
  ["20 pacotes com 6 cartas cada, 120 no total, todas foil. Em japonês.", "20 pacotes"],
  ["1 pacote com 6 cartas, todas foil, com 1 Energia Básica garantida. A coleção tem 30 tipos de Pikachu foil. Em japonês.", "1 pacote"],
  ["1 mini lata lacrada. A foto mostra o expositor; o preço é de 1 lata.", null],
  ["6 pacotes de booster com 6 cartas cada, 36 no total. Só os pacotes, sem acessórios.", "6 pacotes"],
  ["3 pacotes de booster com 6 cartas cada, 3 cartas promocionais (Articuno, Zapdos e Moltres) e 1 pôster impresso dos dois lados.", "3 pacotes + 3 cartas promo"],
  ["3 pacotes de booster com 6 cartas cada, 1 carta promocional foil do Exeggutor de Alola e 1 folha de adesivos.", "3 pacotes + 1 carta promo"],
  ["3 pacotes de booster com 6 cartas cada, 1 carta promocional foil do Lucario e 1 folha de adesivos.", "3 pacotes + 1 carta promo"],
  ["Baralho pronto de 60 cartas, 1 carta promocional do Victini, caixa de baralho, contadores de dano e moeda. Não traz pacotes de booster.", "60 cartas + 1 carta promo"],
  ["Baralho pronto de 60 cartas, 1 carta promocional do Zeraora, caixa de baralho, contadores de dano e moeda. Não traz pacotes de booster.", "60 cartas + 1 carta promo"],
  ["9 pacotes de booster, 1 carta promocional da Nidorina, 16 energias foil, 65 sleeves, guia da coleção, dados, moeda e caixa com 6 divisórias.", "9 pacotes + 1 carta promo"],
  ["8 pacotes de booster com 6 cartas cada, 1 carta promocional foil do Mega Darkrai ex e 1 carta-código. São 49 cartas no total.", "8 pacotes + 1 carta promo"],
  ["8 pacotes de booster com 6 cartas cada, 1 carta promocional foil do Mega Zeraora ex e 1 carta-código. São 49 cartas no total.", "8 pacotes + 1 carta promo"],
  ["Deck pronto para jogar, com 51 cartas (1 líder e 50), 10 cartas DON!!, 1 tapete de jogo e 1 pacote OP-16. Cartas em inglês.", "51 cartas + 1 pacote"],
  ["Deck pronto para jogar, montado em torno do líder da cor indicada no nome.", null],
  ["1 Double Pack: 2 pacotes OP-18 com 12 cartas cada e 1 carta DON!!, de 2 modelos. Cartas em inglês.", "2 pacotes"],
  ["1 pacote com 12 cartas. Em inglês.", "1 pacote"],
  ["24 pacotes com 12 cartas cada, 288 no total. Em inglês.", "24 pacotes"],
  ["24 pacotes de booster de 14 cartas cada.", "24 pacotes"],
  ["Baralho pronto de 60 cartas, caixa de baralho e contadores de dano. Não traz pacotes de booster.", "60 cartas"],
  ["10 pacotes de booster com 6 cartas cada e 6 cartas promocionais. São 66 cartas no total.", "10 pacotes + 6 cartas promo"],
  ["21 cartas no total, 3 delas promocionais.", "21 cartas"],
  ["10 pacotes com 10 cartas cada, 100 no total. Em japonês.", "10 pacotes"],
  ["30 pacotes com 5 cartas cada, 150 no total. Em japonês.", "30 pacotes"],
  ["3 pacotes de 4 cartas, um de cada GEM Pack (Vol.4, Vol.5 e Vol.6), e 1 broche sortido, entre 52 modelos. Cartas em chinês simplificado.", "3 pacotes"],
  ["9 pacotes de booster e 1 carta promocional do Eevee.", "9 pacotes + 1 carta promo"],
  ["1 Double Pack: 2 pacotes OP-17 e 1 carta DON!!, de 2 modelos. Cartas em inglês.", "2 pacotes"],
  ["2 pacotes EB-05, 70 sleeves especiais e 10 cartas promocionais, uma de cada modelo.", "2 pacotes + 10 cartas promo"],
  ["6 cartas: Luffy ST21-001, Enel OP05-098, Perona OP08-021, Chopper OP08-001, Sugar OP10-003 e Usopp OP10-042. Não traz pacotes de booster.", "6 cartas"],
  ["1 playmat e 1 carta de Estágio \"The Empty Throne\".", null],
  ["1 playmat e 1 carta do Luffy.", null],
  ["1 pacote com 3 cartas, em japonês. São 3 modelos de carta ao todo.", "1 pacote"],
  ["1 carta Monkey D. Luffy P-159, em japonês. Foi brinde da revista Weekly Shonen Jump nº 33, de 13/07/2026.", "1 carta promo"],
  ["24 pacotes de booster com 14 cartas cada: 7 comuns, 3 incomuns, 2 foil raras ou melhores, 1 foil de qualquer raridade e 1 ficha.", "24 pacotes"],
];

test("G1010: cada texto da tabela de hoje dá a linha curta conferida", () => {
  const hoje = [...new Set(contentsTexts())];
  assert.equal(hoje.length, 46);
  assert.deepEqual(hoje, TABELA.map(([texto]) => texto), "a tabela mudou: confira a linha curta do texto novo");
  for (const [texto, curta] of TABELA) {
    assert.equal(shortContentsOf(texto) ?? null, curta, texto);
  }
});

test("#490: \"1 carta …\" vira \"1 carta\", e com brinde ou promocional, \"1 carta promo\"", () => {
  const luffy = TABELA.find(([texto]) => /P-159/.test(texto));
  assert.equal(shortContentsOf(luffy[0]), "1 carta promo");
  assert.equal(shortContentsOf("1 carta Pikachu, em japonês."), "1 carta");
  assert.equal(shortContentsOf("1 carta promocional foil do Mew, em japonês."), "1 carta promo");
  assert.equal(shortContentsOf(`1 carta promocional foil do Mew. ${NO_BOOSTER}`), "1 carta promo, sem pacotes");
  // Com pacote, a carta foil não entra na linha.
  for (const nome of ["Greninja ex", "Sylveon ex"]) {
    const [texto] = TABELA.find(([t]) => t.includes(nome));
    assert.equal(shortContentsOf(texto), "3 pacotes", nome);
  }
  // Só no começo do texto: "1 playmat e 1 carta" segue sem linha.
  assert.equal(shortContentsOf("1 playmat e 1 carta do Luffy."), undefined);
  assert.equal(shortContentsOf("21 cartas no total, 3 delas promocionais."), "21 cartas");
});

test("G1010: os exemplos do Designer, e a maior linha tem 27 letras", () => {
  const linhas = TABELA.map(([, curta]) => curta).filter(Boolean);
  for (const ex of [
    "3 pacotes + 1 carta promo",
    "60 cartas + 1 carta promo",
    "9 pacotes + 1 carta promo",
    "20 pacotes",
    "1 carta promo, sem pacotes",
    "51 cartas + 1 pacote",
  ]) {
    assert.ok(linhas.includes(ex), ex);
  }
  assert.equal(Math.max(...linhas.map((l) => l.length)), 27);
  // Mini Lata, playmats e GEM Pack sem número: sem linha.
  for (const texto of [
    "1 mini lata lacrada. A foto mostra o expositor; o preço é de 1 lata.",
    "1 playmat e 1 carta do Luffy.",
    "Caixa lacrada com pacotes de 4 cartas, todas foil, em chinês simplificado.",
  ]) {
    assert.equal(shortContentsOf(texto), undefined, texto);
  }
  assert.equal(shortContentsOf(undefined), undefined);
  assert.equal(shortContentsOf(""), undefined);
});

test("G1010: \"Não traz pacotes\" nunca vira \"N pacotes\"", () => {
  const hiroshima = TABELA.find(([texto]) => /Hiroshima/.test(texto));
  assert.equal(shortContentsOf(hiroshima[0]), "1 carta promo, sem pacotes");
  assert.equal(shortContentsOf(`Baralho pronto de 60 cartas e 1 pacote de marcadores. ${NO_BOOSTER}`), "60 cartas");
  assert.equal(shortContentsOf(`${NO_BOOSTER} Vem com 2 pacotes de sleeves e 1 carta promocional.`), "1 carta promo, sem pacotes");
  // Só promo, sem a frase da tabela: não diz "sem pacotes".
  assert.equal(shortContentsOf("Vem com 2 cartas promocionais."), "2 cartas promo");
  for (const [texto, curta] of TABELA) {
    if (texto.includes(NO_BOOSTER) && curta) {
      assert.doesNotMatch(curta, /\d+ pacotes?\b/, texto);
    }
  }
});

test("G1010: teto de 28 letras, tirando a última parte", () => {
  assert.equal(SHORT_CONTENTS_MAX, 28);
  assert.equal(shortContentsOf("12 pacotes de booster e 12 cartas promocionais."), "12 pacotes + 12 cartas promo");
  assert.equal(
    shortContentsOf("Baralho pronto de 60 cartas, 120 pacotes de booster e 10 cartas promocionais."),
    "60 cartas + 120 pacotes",
  );
  assert.equal(shortContentsOf("100 pacotes de booster e 100 cartas promocionais."), "100 pacotes");
  // ", sem pacotes" é a última parte: sai quando não cabe, e a promo fica.
  assert.equal(shortContentsOf(`${NO_BOOSTER} Vem com 1000 cartas promocionais.`), "1000 cartas promo");
  assert.equal(shortContentsOf(`${NO_BOOSTER} Vem com 10 cartas promocionais.`), "10 cartas promo, sem pacotes");
  assert.equal(shortContentsOf(`${NO_BOOSTER} Vem com 100 cartas promocionais.`), "100 cartas promo");
  // Uma parte só, longa demais: sem linha.
  assert.equal(shortContentsOf("123456789012345678901 pacotes de booster."), undefined);
  for (const texto of contentsTexts()) {
    assert.ok((shortContentsOf(texto) ?? "").length <= SHORT_CONTENTS_MAX, texto);
  }
});

test("G1010: a linha é feita no servidor, com o mesmo nome e idioma do produto", () => {
  assert.match(catalogo, /^import "server-only";/);
  assert.match(catalogo, /contentsLine: shortContentsOf\(contentsOf\(\{ game: it\.game, name, language \}\)\),/);
  assert.doesNotMatch(card, /sealed-guide/);
  assert.doesNotMatch(pagina, /sealed-guide/);
});

test("G1010: no card, logo depois do nome e antes do meta, sem linha no acessório", () => {
  const trecho = card.slice(card.indexOf("</h3>"), card.indexOf("{item.meta}"));
  assert.match(
    trecho,
    /\{sealed && item\.contentsLine && \(\s*<p className="text-xs font-semibold leading-snug text-outline">\{item\.contentsLine\}<\/p>\s*\)\}/,
  );
  assert.doesNotMatch(card.slice(card.indexOf("{item.meta}")), /contentsLine/);
});

test("G1010: na página, \"Vem: \" colado no título, antes do subtítulo", () => {
  assert.match(pagina, /const contentsLine = item\.kind === "sealed" \? item\.contentsLine : undefined;/);
  const trecho = pagina.slice(pagina.indexOf("{rating}"), pagina.indexOf('<p className="mt-3 text-base text-muted max-lg:order-1">{subtitle}'));
  assert.ok(trecho.length > 0);
  assert.match(
    trecho,
    /\{contentsLine && \(\s*<p className="mt-1 text-sm font-semibold leading-\[18px\] text-brand-soft lg:mt-3 lg:text-base">\s*<span className="text-white">Vem: <\/span>\s*\{contentsLine\}\s*<\/p>\s*\)\}/,
  );
  assert.doesNotMatch(trecho, /order-1/);
});

test("G1010: com a linha, as 4 margens do celular somam -20 px; sem ela, as de hoje", () => {
  // -8: caixa de compra.
  assert.match(pagina, /sticker rounded-\[14px\] \$\{contentsLine \? "max-lg:mt-0" : "max-lg:mt-2"\} max-lg:flex/);
  // -4: "ou R$ … em 6x".
  assert.match(pagina, /<p className=\{`\$\{contentsLine \? "mt-1 lg:mt-2" : "mt-2"\} text-sm text-muted`\}>\s*\{\/\* G449/);
  // -4: linha do ADICIONAR; no computador, a mesma margem de hoje (com e sem aviso).
  assert.match(
    pagina,
    /\$\{contentsLine \? `max-lg:mt-2\.5 \$\{notice \? "lg:mt-3\.5" : "lg:mt-5"\}` : `mt-3\.5 \$\{notice \? "" : "lg:mt-5"\}`\} flex items-stretch gap-3 lg:flex-wrap/,
  );
  // -4: COMPRAR AGORA.
  assert.match(pagina, /\$\{contentsLine \? "max-lg:mt-2 lg:mt-3" : "mt-3"\} w-full max-lg:shrink-0 \$\{BUY_NOW_BUTTON\}/);
  // A soma, em px do Tailwind (1 = 4 px): 20 px a menos só com a linha.
  const px = (c) => Number(c.match(/mt-([\d.]+)/)[1]) * 4;
  const antes = ["max-lg:mt-2", "mt-2", "mt-3.5", "mt-3"].map(px);
  const com = ["max-lg:mt-0", "mt-1", "max-lg:mt-2.5", "max-lg:mt-2"].map(px);
  assert.equal(antes.reduce((a, b) => a + b) - com.reduce((a, b) => a + b), 20);
});

const { isLigaPhoto } = await import("../lib/photo.ts");
const art = ler("components/ui/ArtPlaceholder.tsx");

test("G1012: isLigaPhoto só com a foto da Liga, direta ou pelo /foto?u=", () => {
  const liga = "https://repositorio.sbrauble.com/arquivos/up/ed_mtg/selados/lucario.jpg";
  assert.equal(isLigaPhoto(liga), true);
  assert.equal(isLigaPhoto(`/foto?u=${encodeURIComponent(liga)}`), true);
  assert.equal(isLigaPhoto(`/foto?u=${encodeURIComponent(liga)}&canto=limpo`), true);
  for (const outra of [
    undefined,
    "",
    "https://http2.mlstatic.com/D_NQ_NP_1.jpg",
    `/foto?u=${encodeURIComponent("https://http2.mlstatic.com/D_NQ_NP_1.jpg")}`,
    "https://m.media-amazon.com/images/I/1.jpg",
    "/foto?item=abc.jpg",
    "https://api.loja/api/item-photos/abc.jpg",
    "/img/selado/box.webp",
    "https://repositorio.sbrauble.com.outro.site/foto.jpg",
    "https://outro.site/?u=https://repositorio.sbrauble.com/x.jpg",
    "/foto?u=nao-e-endereco",
  ]) {
    assert.equal(isLigaPhoto(outra), false, String(outra));
  }
});

test("G1012: o zoom de 1,4x é só no celular, só na foto da página do selado", () => {
  assert.match(art, /zoomMobile = false,/);
  assert.match(art, /\$\{zoomMobile \? " max-lg:scale-\[1\.4\]" : ""\}/);
  assert.equal(art.match(/className=\{className\}/g).length, 2);
  assert.doesNotMatch(art, /(?<!max-lg:)scale-\[/);
  // A página: o quadro baixo do celular, que já corta a sobra.
  const quadro = pagina.slice(pagina.indexOf('<div className="relative h-[clamp(112px,15svh,200px)] overflow-hidden'));
  const foto = quadro.slice(0, quadro.indexOf("/>"));
  assert.match(foto, /fit="contain-mobile"\s+zoomMobile=\{isLigaPhoto\(item\.imageURL\)\}/);
  assert.equal(pagina.match(/zoomMobile/g).length, 1);
  // O card da grade fica fora.
  assert.doesNotMatch(card, /zoomMobile|isLigaPhoto/);
});

const { singlePackOf } = await import("../lib/sealed-guide.ts");
const rota = ler("app/selado/[slug]/page.tsx");
const CAIXA = { slug: "pokemon-30th-jap-booster-box" };
const pacote = (extra = {}) => ({ kind: "sealed", slug: "pokemon-30th-booster-jp", price: 5590, ...extra });

test("G1003: a caixa 30 anos JP acha o pacote avulso à venda, com o preço do sistema", () => {
  assert.deepEqual(singlePackOf(CAIXA, [pacote()]), { slug: "pokemon-30th-booster-jp", price: 5590 });
  assert.deepEqual(singlePackOf(CAIXA, [pacote({ price: 6190 })]), { slug: "pokemon-30th-booster-jp", price: 6190 });
});

test("G1003 (Q7): no catálogo de teste, o link leva o preço no Pix do pacote, não o do cartão", async () => {
  // O recorte do catálogo público de 13/12 (o mesmo do lote 168a), servido no lugar do servidor.
  const bruto = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));
  const cru = bruto.items.find((it) => it.slug === "pokemon-30th-booster-jp");
  const antes = { api: process.env.STOREFRONT_API, fetch: globalThis.fetch };
  process.env.STOREFRONT_API = "https://catalogo.teste";
  globalThis.fetch = async () => new Response(JSON.stringify(bruto), { headers: { "content-type": "application/json" } });
  try {
    const { loadCatalog } = await import("../lib/catalog.ts");
    const { sealed } = await loadCatalog();
    const caixa = sealed.find((s) => s.slug === CAIXA.slug);
    const avulso = sealed.find((s) => s.slug === "pokemon-30th-booster-jp");
    // O teste só prova algo se o cartão e o Pix forem diferentes no catálogo.
    assert.ok(avulso.cardPrice !== undefined && avulso.cardPrice !== avulso.price);
    assert.equal(avulso.price, Math.round(cru.askBRL * 100));
    assert.deepEqual(singlePackOf(caixa, sealed), { slug: avulso.slug, price: avulso.price });
  } finally {
    globalThis.fetch = antes.fetch;
    if (antes.api === undefined) delete process.env.STOREFRONT_API;
    else process.env.STOREFRONT_API = antes.api;
  }
});

test("G1003: sem linha com o pacote esgotado, em pré-venda, fora do catálogo, ou em outra caixa", () => {
  assert.equal(singlePackOf(CAIXA, [pacote({ soldOut: true })]), undefined);
  assert.equal(singlePackOf(CAIXA, [pacote({ shipsFrom: "2027-01-10" })]), undefined);
  assert.equal(singlePackOf(CAIXA, []), undefined);
  assert.equal(singlePackOf({ slug: "pokemon-30th-booster-jp" }, [pacote()]), undefined);
  assert.equal(singlePackOf({ slug: "pokemon-etb-30-anos" }, [pacote()]), undefined);
});

// G1003 OP18 (design.md, "G1052 + G1003 OP18"): a linha saiu de baixo do "ou R$ … em 6x" e foi
// para logo depois do COMPRAR AGORA, para o botão não descer. Os testes do par estão em
// g1003-op18-caixa-pacote.test.mjs.
test("G1003: o link fica logo abaixo do COMPRAR AGORA, no bloco de compra, sem preço no código", () => {
  assert.match(rota, /pairLink=\{pairLinkOf\(item, sealed\)\}/);
  const linha =
    /\{pairLink && \(\s*<Link\s+href=\{`\/selado\/\$\{pairLink\.slug\}`\}\s+className="mt-2 inline-block py-\[2px\] text-sm font-semibold text-brand-soft underline underline-offset-2"\s*>\s*\{pairLink\.label\} \{brl\(pairLink\.price\)\} no Pix ›\s*<\/Link>\s*\)\}/;
  assert.match(pagina, linha);
  const at = pagina.search(linha);
  assert.ok(pagina.indexOf("COMPRAR AGORA\n              </button>") < at);
  assert.ok(at < pagina.indexOf("{/* Specs */}"));
  // Dentro da caixa de compra: o esgotado da caixa troca tudo pelo PERGUNTAR.
  assert.ok(pagina.indexOf("<SoldOutBox") < at);
  // Entre o "ou R$ … em 6x" e o kit não sobra link.
  assert.doesNotMatch(pagina.slice(pagina.indexOf("no cartão`}"), pagina.indexOf("{kit && (")), /<Link/);
  assert.doesNotMatch(pagina + rota, /55,90|5590/);
  assert.equal(pagina.match(/no Pix ›/g).length, 1);
});

// #490 item 7 (design.md, "#490 item 7 + G1020 botão"): o link ocupa 24 px. Desde a G1003 OP18
// ele fica abaixo do COMPRAR AGORA, com 8 px de margem, e não empurra o botão.
// A conta sai das classes e do tema do Tailwind; não é medida na tela.
test("#490 item 7: o link do par ocupa 24 px (linha + padding), mais 8 px de margem", () => {
  const classes = pagina.match(/className="([^"]*)"\s*>\s*\{pairLink\.label\}/)[1].split(/\s+/);
  const tema = readFileSync(new URL("../node_modules/tailwindcss/theme.css", import.meta.url), "utf8");
  const nosso = ler("../shared/arcade.css") + ler("app/globals.css");
  // Nem a loja nem o arcade trocam o tamanho do text-sm ou o passo do espaçamento.
  assert.doesNotMatch(nosso, /--text-sm|--spacing\s*:/);
  const rem = (v) => Number(v) * 16;
  const passo = rem(tema.match(/--spacing:\s*([\d.]+)rem/)[1]);
  const fonte = rem(tema.match(/--text-sm:\s*([\d.]+)rem/)[1]);
  const [a, b] = tema.match(/--text-sm--line-height:\s*calc\(([\d.]+)\s*\/\s*([\d.]+)\)/).slice(1).map(Number);
  const linha = fonte * (a / b);
  const medida = (prefixo) => {
    const c = classes.find((x) => x.startsWith(`${prefixo}-`));
    if (!c) return 0;
    const v = c.slice(prefixo.length + 1);
    return /^\[(\d+)px\]$/.test(v) ? Number(v.slice(1, -3)) : Number(v) * passo;
  };
  assert.ok(classes.includes("text-sm") && classes.includes("inline-block"));
  assert.ok(!classes.some((c) => /^(leading|h|min-h|my|mb|pt|pb)-/.test(c)), classes.join(" "));
  assert.equal(linha, 20);
  assert.equal(linha + 2 * medida("py"), 24);
  assert.equal(medida("mt"), 8);
});
