import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { renameCheckOf, renameDialogProps, renameDoneText, RenameBlockBody } = await vite.ssrLoadModule("/src/renameWarning.tsx");
const { ApiError } = await vite.ssrLoadModule("/src/errors.ts");
const { spClock } = await vite.ssrLoadModule("/src/format.ts");

// G332: os textos do Designer (review/design.md, "G332 · aviso de troca de nome"). Dado inventado.

const check = (blocks = {}, warnings = {}) => ({
  renameCheck: true,
  oldSKU: "sealed|onepiece|caixa inventada|||",
  newSKU: "sealed|onepiece|caixa renomeada|||",
  blocks,
  warnings,
});

const noop = () => {};
const dialog = (c, on = {}) => renameDialogProps(c, { confirm: noop, cancel: noop, openOrders: noop, ...on });
const html = (c) => renderToStaticMarkup(dialog(c).children);
// O texto como a pessoa lê: sem as tags e com os espaços juntados.
const text = (c) =>
  html(c)
    .replace(/<\/(p|li)>/g, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
const orders = (...numbers) => numbers.map((number) => ({ id: `id${number}`, number }));

const BLOCK_CLOSE = "Nada foi salvo, nem os outros campos.";

test("1. cada bloqueio abre a janela sem o botão de seguir, com a linha exata e o fecho", () => {
  const cases = [
    [{ pending: orders(12) }, "1 pedido esperando pagamento (#12). Espere pagar ou vencer, ou cancele em Pedidos."],
    [{ paid: orders(13) }, "1 pedido pago e em aberto (#13). Conclua ou cancele em Pedidos."],
    [{ noStock: orders(14) }, "1 pedido pago que não baixou o estoque (#14). Resolva em Pedidos antes."],
    [{ carts: 1 }, "1 carrinho reservado no site. Espere a reserva vencer ou cancele o pedido em Pedidos."],
  ];
  for (const [blocks, line] of cases) {
    const c = check(blocks);
    const props = dialog(c);
    assert.equal(props.title, "Não dá para trocar o nome agora");
    assert.equal(props.confirm, undefined, "bloqueio não tem botão de seguir");
    assert.equal(props.other.label, "Abrir Pedidos");
    const got = text(c);
    assert.ok(
      got.startsWith(
        "O nome faz parte do código do produto. Com o nome novo, o código muda e quebra o que o cliente já fez:",
      ),
      got,
    );
    assert.ok(got.includes(line), `${got}\nsem: ${line}`);
    assert.ok(got.endsWith(BLOCK_CLOSE), got);
    assert.match(html(c), /<p class="[^"]*text-xs[^"]*">Nada foi salvo, nem os outros campos.<\/p>/);
  }
});

test("1b. carrinho com a hora: a última vence às hh:mm; pedido com link", () => {
  const until = new Date(Date.now() + 30 * 60_000);
  const hhmm = spClock(until.toISOString(), Date.now());
  assert.match(hhmm, /\d{2}:\d{2}$/);
  assert.ok(text(check({ carts: 2, cartsUntil: until.toISOString() })).includes(`A última vence às ${hhmm}.`));
  assert.ok(!text(check({ carts: 2 })).includes("vence às"));

  const opened = [];
  const props = dialog(check({ pending: orders(7, 9) }), { openOrders: (id) => opened.push(id ?? "pedidos") });
  const markup = renderToStaticMarkup(props.children);
  assert.match(markup, /<button type="button"[^>]*>#7<\/button>, <button type="button"[^>]*>#9<\/button>/);
  props.other.onClick();
  // Clica no #9 de verdade: o botão chama o pedido dele.
  const buttons = [];
  const walk = (node) => {
    if (Array.isArray(node)) {
      node.forEach(walk);
    } else if (node && typeof node === "object" && node.props) {
      if (node.type === "button") {
        buttons.push(node);
      }
      walk(node.props.children);
    }
  };
  walk(RenameBlockBody(props.children.props));
  assert.equal(buttons.length, 2);
  buttons[1].props.onClick();
  assert.deepEqual(opened, ["pedidos", "id9"]);

  // Bloqueio não salva por nenhum caminho: o confirmar e o fechar só fecham.
  let saved = 0;
  let closed = 0;
  const block = dialog(check({ carts: 1 }), { confirm: () => saved++, cancel: () => closed++ });
  block.onConfirm();
  block.onCancel();
  assert.equal(saved, 0);
  assert.equal(closed, 2);
});

test("2. bloqueio com kit junto: só a janela 1, com o que ainda vai pedir confirmação", () => {
  const c = check({ pending: orders(12) }, { kits: [5] });
  const props = dialog(c);
  assert.equal(props.title, "Não dá para trocar o nome agora");
  assert.equal(props.confirm, undefined);
  const got = text(c);
  assert.ok(got.endsWith(`Depois disso, ainda vai pedir confirmação para: kit. ${BLOCK_CLOSE}`), got);
  assert.ok(!got.includes("Kit 5 un sai do site"), "a linha do aviso não entra na janela 1");
});

test("3. com 3 casos do aviso, o título diz 3 coisas e as linhas seguem a ordem da tabela", () => {
  const c = check(
    {},
    { otherLots: { lots: 2, units: 7 }, slides: [2], kits: [5], priceAction: { action: 49.9, panel: 55.9 } },
  );
  const props = dialog(c);
  assert.equal(props.title, "Trocar o nome solta 4 coisas");
  const three = check({}, { slides: [2], kits: [5], otherLots: { lots: 2, units: 7 } });
  assert.equal(dialog(three).title, "Trocar o nome solta 3 coisas");
  const got = text(three);
  const lines = [
    "Kit 5 un sai do site. Refaça no Editar do produto.",
    "Slide 2 da capa some do site. Escolha o produto de novo em Anúncios.",
    "2 outros lotes em estoque (7 un) ficam com o nome velho: o site mostra 2 anúncios. Troque o nome deles também.",
  ];
  let at = -1;
  for (const line of lines) {
    const i = got.indexOf(line);
    assert.ok(i > at, `${got}\nfora de ordem ou sem: ${line}`);
    at = i;
  }
  assert.ok(
    got.startsWith(
      "O código muda de sealed|onepiece|caixa inventada||| para sealed|onepiece|caixa renomeada|||. Isto continua preso ao código velho:",
    ),
    got,
  );
  assert.ok(got.endsWith("Nada foi salvo ainda."), got);
  assert.match(html(three), /<span class="break-all font-mono text-xs">sealed\|onepiece\|caixa inventada\|\|\|<\/span>/);
  assert.equal(dialog(check({}, { kits: [5] })).title, "Trocar o nome solta 1 coisa");
});

test("3b. as outras linhas do aviso, com o texto do Designer", () => {
  const cases = [
    [
      { packParent: { units: 36, child: "Caixa OP18" } },
      "36 un de Caixa OP18 que vêm de dentro deste produto saem do site. Refaça o vínculo no Editar.",
    ],
    [
      { packChild: { parent: "Caixa OP18", perUnit: 24, units: 240 } },
      "Vem dentro de Caixa OP18, 24 por unidade: 240 un que vêm de lá saem do site. Refaça o vínculo no Editar.",
    ],
    [
      { priceAction: { action: 49.9, panel: 55.9 } },
      "Preço de ação de R$ 49,90 cai: o site volta a R$ 55,90 na hora e só volta com deploy.",
    ],
    [{ popup: true }, "O pop-up some do site. Escolha o produto de novo em Anúncios."],
    [{ slides: [3], popup: true }, "Slide 3 da capa e o pop-up somem do site. Escolha o produto de novo em Anúncios."],
    [
      { otherLots: { lots: 1, units: 3 } },
      "1 outro lote em estoque (3 un) fica com o nome velho: o site mostra 2 anúncios. Troque o nome deles também.",
    ],
  ];
  for (const [warnings, line] of cases) {
    assert.ok(text(check({}, warnings)).includes(line), `${text(check({}, warnings))}\nsem: ${line}`);
  }
  assert.equal(dialog(check({}, { slides: [3], popup: true })).title, "Trocar o nome solta 1 coisa");
});

test("4. o foco nasce no Voltar, que é o rosa, e Esc e clique fora não salvam", () => {
  let saved = 0;
  let back = 0;
  const props = dialog(check({}, { kits: [5] }), { confirm: () => saved++, cancel: () => back++ });
  assert.equal(props.confirm, "Trocar mesmo assim");
  assert.equal(props.cancel, "Voltar");
  assert.equal(props.stayFirst, true);
  props.onCancel();
  assert.equal(saved, 0);
  assert.equal(back, 1);
  // O ConfirmDialog põe o foco (ref safe) no botão de onCancel, e o Esc e o fundo chamam onCancel.
  const src = readFileSync(new URL("../src/components/ui/confirm.tsx", import.meta.url), "utf8");
  assert.match(src, /<Button ref=\{safe\} variant=\{stayFirst \? "primary" : "outline"\} onClick=\{onCancel\}>/);
  assert.match(src, /e\.key === "Escape"\) \{\s*onCancel\(\);/);
  assert.match(src, /bg-outline\/60 p-4" onClick=\{onCancel\}/);
  // O Editar passa o cancel da janela como só fechar.
  const form = readFileSync(new URL("../src/components/PurchasesPage.tsx", import.meta.url), "utf8");
  assert.match(form, /cancel: \(\) => setRename\(null\),/);
});

test("5. plurais pelo número", () => {
  assert.ok(text(check({ pending: orders(1) })).includes("1 pedido esperando pagamento (#1)."));
  assert.ok(text(check({ pending: orders(1, 2) })).includes("2 pedidos esperando pagamento (#1, #2)."));
  assert.ok(text(check({ paid: orders(1, 2) })).includes("2 pedidos pagos e em aberto (#1, #2)."));
  assert.ok(text(check({ noStock: orders(1, 2) })).includes("2 pedidos pagos que não baixaram o estoque (#1, #2)."));
  assert.ok(text(check({ carts: 2 })).includes("2 carrinhos reservados no site."));
  assert.ok(text(check({}, { kits: [5] })).includes("Kit 5 un sai do site."));
  assert.ok(text(check({}, { kits: [2, 5] })).includes("Kits 2 e 5 un saem do site."));
  assert.ok(text(check({}, { kits: [2, 5, 10] })).includes("Kits 2, 5 e 10 un saem do site."));
  assert.ok(text(check({}, { slides: [1, 4] })).includes("Slides 1 e 4 da capa somem do site."));
  // Números em negrito.
  assert.match(html(check({}, { kits: [2, 5] })), /Kits <strong>2<\/strong> e <strong>5<\/strong> un/);
  assert.match(html(check({ carts: 2 })), /<strong>2<\/strong> carrinhos/);
});

test("6. nenhum texto tem travessão", () => {
  const all = check(
    { pending: orders(1), paid: orders(2, 3), noStock: orders(4), carts: 2, cartsUntil: new Date().toISOString() },
    {
      kits: [2, 5],
      packParent: { units: 36, child: "Caixa" },
      packChild: { parent: "Case", perUnit: 6, units: 6 },
      priceAction: { action: 49.9, panel: 55.9 },
      slides: [1],
      popup: true,
      otherLots: { lots: 2, units: 7 },
    },
  );
  const warnOnly = { ...all, blocks: {} };
  const texts = [
    text(all),
    text(warnOnly),
    dialog(all).title,
    dialog(warnOnly).title,
    renameDoneText(all),
    renameDoneText(check()),
  ];
  for (const t of texts) {
    assert.doesNotMatch(t, /[—–]/, t);
  }
  const src = readFileSync(new URL("../src/renameWarning.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /[—–]/);
});

test("7. troca só de preço, com o mesmo código: nenhuma janela", () => {
  // O servidor só manda o 409 com renameCheck quando o código muda (TestG332SameCodeOpensNothing).
  // Qualquer outra resposta não abre a janela.
  assert.equal(renameCheckOf(undefined), null);
  assert.equal(renameCheckOf(new Error("rede")), null);
  assert.equal(renameCheckOf(new ApiError(400, "negativo")), null);
  assert.equal(renameCheckOf(new ApiError(409, "o item está num carrinho reservado do site")), null);
  assert.equal(renameCheckOf(new ApiError(409, "x", { blocks: {}, warnings: {} })), null);
  assert.equal(renameCheckOf(new ApiError(500, "x", check())), null);
  const c = check({}, { kits: [5] });
  assert.equal(renameCheckOf(new ApiError(409, "x", c)), c);
});

test("depois de trocar: o aviso verde com o que falta refazer", () => {
  assert.equal(
    renameDoneText(check({}, { kits: [5], packParent: { units: 1, child: "x" }, slides: [2] })),
    "Nome trocado. Falta refazer: kit, vínculo, capa.",
  );
  assert.equal(
    renameDoneText(check({}, { packParent: { units: 1, child: "x" }, packChild: { parent: "y", perUnit: 1, units: 1 } })),
    "Nome trocado. Falta refazer: vínculo.",
  );
  assert.equal(renameDoneText(check({}, { slides: [2], popup: true })), "Nome trocado. Falta refazer: capa, pop-up.");
  assert.equal(
    renameDoneText(check({}, { priceAction: { action: 1, panel: 2 }, otherLots: { lots: 1, units: 1 } })),
    "Nome trocado.",
  );
});
