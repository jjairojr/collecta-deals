import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { a100 } from "./letra-grande.mjs";
import { telas } from "./letra-grande-telas.mjs";

// Letra grande 26/12 (G1288-G1323, design.md "Revisão G1288-G1289" e "Pix vencido"). Todas as
// mudanças de letra grande ligam só por @container em em; a 100% nenhuma liga. Aqui cada peça é
// desenhada de verdade e comparada com a main f30f556a58bf, sem as classes de letra grande (a100).
// As únicas diferenças a 100% são as listadas em cada teste, uma por uma.

const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const { barraLetraGrande, BARRA_LETRA_GRANDE_EM, BARRA_MEDIDA_VAR } = await import("../lib/barra-fixa.ts");
const { phoneParts, maskPhone } = await import("../lib/checkout.ts");
const { LOGO_SIZE } = await import("../lib/logo.ts");
const { STEPS } = await import("../lib/checkout-steps.ts");
const hoje = await telas();
/** a100 e o que sobra dele: class vazia. */
const cem = (html) => a100(html).replaceAll(' class=""', "");

// O HTML da main f30f556a58bf, com as mesmas peças e os mesmos dados inventados (letra-grande-telas.mjs).
const MAIN = {
  barra: "<div class=\"barra-fixa fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t-4 border-brand bg-outline px-4 pb-[calc(10px+env(safe-area-inset-bottom))] pt-2.5 lg:hidden\"><div class=\"min-w-0 flex-1\"><div class=\"truncate text-[13px] text-[#c9c9d1]\">Booster inventado</div><div class=\"mt-0.5 whitespace-nowrap text-white\"><strong class=\"text-[18px]\">R$ 55,90</strong><span class=\"text-[13px] text-[#c9c9d1]\"> no Pix</span></div></div><button>COMPRAR AGORA</button></div>",
  barraSaida: "<div class=\"barra-fixa fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t-4 border-brand bg-outline px-4 pb-[calc(10px+env(safe-area-inset-bottom))] pt-2.5 lg:hidden\"><div class=\"min-w-0 flex-1\"><div class=\"truncate text-[13px] text-[#c9c9d1]\">Booster inventado</div><div class=\"text-[13px] text-[#c9c9d1] max-[374px]:text-[12px]\">Sai em março</div><div class=\"mt-0.5 whitespace-nowrap text-white\"><strong class=\"text-[18px]\">R$ 55,90</strong></div></div><button>COMPRAR AGORA</button></div>",
  topo: "<link rel=\"preload\" as=\"image\" href=\"/mascot.png\"/><header class=\"border-b-[6px] border-outline bg-brand\"><div class=\"mx-auto w-full max-w-[1100px] px-5 sm:px-7 flex items-center gap-3 pb-2.5 pt-2\"><a href=\"/\" class=\"flex items-center gap-3\" aria-label=\"Collecta — início\"><span class=\"sticker block h-11 w-11 shrink-0 overflow-hidden rounded-[12px] bg-royal [--sh:3px]\"><img src=\"/mascot.png\" alt=\"\" width=\"44\" height=\"46\" class=\"h-full w-full object-cover\"/></span><span class=\"font-display logo-shadow text-[28px] leading-none text-white\">COLLECTA</span></a><span class=\"ml-auto flex items-center gap-2 text-outline\"><svg xmlns=\"http://www.w3.org/2000/svg\" width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-lock\" aria-hidden=\"true\"><rect width=\"18\" height=\"11\" x=\"3\" y=\"11\" rx=\"2\" ry=\"2\"></rect><path d=\"M7 11V7a5 5 0 0 1 10 0v4\"></path></svg><span class=\"text-[13px] font-bold leading-[1.15]\">Pagamento<br/>seguro</span></span></div></header>",
  passos: "<ol class=\"grid grid-cols-4 gap-2\" aria-label=\"Etapas do checkout\"><li><button type=\"button\" class=\"sticker flex min-h-[52px] w-full flex-col items-center justify-center gap-1 rounded-[10px] px-1 py-2 text-center [--sh:3px] bg-outline text-brand-soft hover:text-white disabled:cursor-default\"><span class=\"flex items-center gap-1 font-pixel text-[10px]\"><svg xmlns=\"http://www.w3.org/2000/svg\" width=\"12\" height=\"12\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-check\" aria-hidden=\"true\"><path d=\"M20 6 9 17l-5-5\"></path></svg></span><span class=\"text-[11px] leading-none sm:text-xs\">Entrega</span></button></li><li><button type=\"button\" disabled=\"\" aria-current=\"step\" class=\"sticker flex min-h-[52px] w-full flex-col items-center justify-center gap-1 rounded-[10px] px-1 py-2 text-center [--sh:3px] bg-brand text-white disabled:cursor-default\"><span class=\"flex items-center gap-1 font-pixel text-[10px]\">2</span><span class=\"text-[11px] leading-none sm:text-xs\">Dados</span></button></li><li><button type=\"button\" class=\"sticker flex min-h-[52px] w-full flex-col items-center justify-center gap-1 rounded-[10px] px-1 py-2 text-center [--sh:3px] bg-outline text-faint disabled:cursor-default\"><span class=\"flex items-center gap-1 font-pixel text-[10px]\">3</span><span class=\"text-[11px] leading-none sm:text-xs\">Pagamento</span></button></li><li><button type=\"button\" disabled=\"\" class=\"sticker flex min-h-[52px] w-full flex-col items-center justify-center gap-1 rounded-[10px] px-1 py-2 text-center [--sh:3px] bg-outline text-faint disabled:cursor-default\"><span class=\"flex items-center gap-1 font-pixel text-[10px]\">4</span><span class=\"text-[11px] leading-none sm:text-xs\">Revisão</span></button></li></ol>",
  etapa: "<section class=\"sticker rounded-[14px] bg-surface p-5 sm:p-6 [--sh:5px]\"><div class=\"mb-5 flex items-baseline gap-3\"><span class=\"font-pixel text-[9px] text-brand\">01</span><h2 tabindex=\"-1\" class=\"scroll-mt-6 font-display text-2xl font-bold leading-none text-white outline-none\">Para onde vai?</h2></div><p>Conteúdo</p></section>",
  revisao: "<div class=\"rounded-[12px] border-[3px] border-outline p-4\"><div class=\"mb-2 flex items-center justify-between gap-3\"><h3 class=\"font-pixel text-[9px] text-brand-soft\">SEUS DADOS</h3><button type=\"button\" class=\"min-h-[44px] px-2 text-sm text-brand-soft underline-offset-4 hover:underline\">Alterar</button></div><div class=\"space-y-1 text-sm text-white\"><p>Fulano</p></div></div>",
  escolha: "<button type=\"button\" role=\"radio\" aria-checked=\"false\" class=\"sticker rounded-[12px] [--sh:3px] flex min-h-[64px] w-full flex-col items-stretch justify-center px-3.5 py-3 text-left transition-colors bg-outline text-[#c9c9d1] hover:text-white\"><span class=\"flex w-full items-center gap-3 max-[399px]:flex-wrap max-[399px]:gap-y-1\"><span aria-hidden=\"true\" class=\"flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-[3px] border-[#6b6b74]\"></span><span class=\"min-w-0 flex-1\"><span class=\"block font-pixel text-[9px] leading-relaxed\">RETIRAR EM GOIANIA</span><span class=\"block text-[13px] leading-snug text-muted\">Linha um</span><span class=\"block text-[13px] leading-snug text-muted\">Linha dois</span></span><span data-preco-escolha=\"true\" class=\"flex shrink-0 flex-col items-end max-[399px]:basis-full max-[399px]:items-start max-[399px]:pl-9\"><span class=\"font-pixel text-[12px]\">Grátis</span></span></span><span class=\"mt-2.5 block border-t-2 pt-2 text-[13px] font-bold leading-snug text-white border-white/10\">Uma nota</span></button>",
  escolhaSr: "<button type=\"button\" role=\"radio\" aria-checked=\"false\" class=\"sticker rounded-[12px] [--sh:3px] flex min-h-[64px] w-full flex-col items-stretch justify-center px-3.5 py-3 text-left transition-colors bg-outline text-[#c9c9d1] hover:text-white\"><span class=\"flex w-full items-center gap-3 max-[399px]:flex-wrap max-[399px]:gap-y-1\"><span aria-hidden=\"true\" class=\"flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-[3px] border-[#6b6b74]\"></span><span class=\"min-w-0 flex-1\"><span class=\"block font-pixel text-[9px] leading-relaxed\">RETIRAR EM GOIANIA</span><span class=\"block text-[13px] leading-snug text-muted\">Linha um</span><span class=\"block text-[13px] leading-snug text-muted\">Linha dois</span></span><span data-preco-escolha=\"true\" class=\"flex shrink-0 flex-col items-end max-[399px]:basis-full max-[399px]:items-start max-[399px]:pl-9\"><span class=\"font-pixel text-[12px]\">Grátis</span></span></span><span class=\"mt-2.5 block border-t-2 pt-2 text-[13px] font-bold leading-snug text-white border-white/10\">Uma nota</span></button>",
  campo: "<label class=\"block min-w-0 \"><span class=\"mb-1.5 block font-pixel text-[8px] text-brand-soft\">SEU CEP</span><span class=\"sticker flex overflow-hidden rounded-[10px] bg-white \" style=\"--sh:0px;border-width:3px\"><input aria-label=\"Seu CEP\" class=\"min-w-0 flex-1 bg-transparent px-3 text-outline outline-none placeholder:text-faint py-2.5 text-base sm:text-sm\" name=\"cep\" value=\"\"/></span></label>",
  campoGrande: "<label class=\"block min-w-0 \"><span class=\"mb-1.5 block font-pixel text-[8px] text-brand-soft\">SEU CEP</span><span class=\"sticker flex overflow-hidden rounded-[10px] bg-white \" style=\"--sh:0px;border-width:3px\"><input placeholder=\"00000-000\" aria-label=\"Seu CEP\" class=\"min-w-0 flex-1 bg-transparent px-3 text-outline outline-none placeholder:text-faint h-[50px] text-[22px]\" name=\"cep\" value=\"\"/></span></label>",
  campoCabe: "<label class=\"block min-w-0 \"><span class=\"mb-1.5 block font-pixel text-[8px] text-brand-soft\">SEU CEP</span><span class=\"sticker flex overflow-hidden rounded-[10px] bg-white \" style=\"--sh:0px;border-width:3px\"><input aria-label=\"Seu CEP\" class=\"min-w-0 flex-1 bg-transparent px-3 text-outline outline-none placeholder:text-faint py-2.5 text-base sm:text-sm\" name=\"cep\" value=\"\"/></span></label>",
  campoGrandeCabe: "<label class=\"block min-w-0 \"><span class=\"mb-1.5 block font-pixel text-[8px] text-brand-soft\">SEU CEP</span><span class=\"sticker flex overflow-hidden rounded-[10px] bg-white \" style=\"--sh:0px;border-width:3px\"><input placeholder=\"00000-000\" aria-label=\"Seu CEP\" class=\"min-w-0 flex-1 bg-transparent px-3 text-outline outline-none placeholder:text-faint h-[50px] text-[22px]\" name=\"cep\" value=\"\"/></span></label>"
};

test("as peças sem mudança a 100% saem iguais à main", () => {
  for (const k of ["etapa", "revisao", "escolha", "campo", "campoGrande"]) {
    assert.equal(cem(hoje[k]), MAIN[k], k);
  }
});

test("G1289: a barra do produto a 100% é a da main; só o flex passou para um div por dentro", () => {
  for (const k of ["barra", "barraSaida"]) {
    const h = cem(hoje[k])
      .replace("z-40 border-t-4", "z-40 flex items-center gap-3 border-t-4")
      .replace('<div class="flex items-center gap-3">', "")
      .replace(/<\/div>$/, "");
    assert.equal(h, MAIN[k], k);
  }
});

test("G1289/G1290: o topo do checkout e do pedido a 100% é o da main", () => {
  // O logo: 28 px a partir de 320 de largura (8,75% de 320 = 28). O espaço antes do <br> não aparece.
  const h = cem(hoje.topo)
    .replace(LOGO_SIZE, "text-[28px]")
    .replace("Pagamento <br/>seguro", "Pagamento<br/>seguro");
  assert.equal(h, MAIN.topo);
  assert.equal(LOGO_SIZE, "text-[min(28px,8.75vw)] [-webkit-text-size-adjust:none] [text-size-adjust:none]");
  assert.equal(Math.min(28, 0.0875 * 320), 28);
  assert.ok(ler("components/chrome/Header.tsx").includes("${LOGO_SIZE} leading-none text-white sm:text-[34px]"));
});

test("G1291/G1315: os passos a 100% são os da main, com os nomes Pagar e Revisar", () => {
  assert.deepEqual(STEPS.map((s) => s.label), ["Entrega", "Dados", "Pagar", "Revisar"]);
  // O passo atual: aria-disabled no lugar de disabled (o leitor de tela não diz "desativado").
  // O feito diz "concluída". O cursor do atual continua o de sempre.
  assert.match(hoje.passos, /aria-disabled="true" aria-current="step"/);
  assert.match(hoje.passos, /aria-label="Entrega, concluída"/);
  const h = cem(hoje.passos)
    .replace(/^<div>|<\/div>$/g, "")
    .replace(' aria-label="Entrega, concluída"', "")
    .replace('aria-disabled="true"', 'disabled=""')
    .replaceAll(" aria-disabled:cursor-default", "")
    .replace(">Pagar<", ">Pagamento<")
    .replace(">Revisar<", ">Revisão<");
  assert.equal(h, MAIN.passos);
});

test("G1316: a escolha com nome para o leitor de tela só ganha aria e ids", () => {
  assert.match(hoje.escolhaSr, /aria-label="Retirar em Goiânia-GO, grátis" aria-describedby="(\S+)-l0 \1-l1 \1-nota"/);
  const h = cem(hoje.escolhaSr).replace(/ (aria-label|aria-describedby|id)="[^"]*"/g, "");
  assert.equal(h, MAIN.escolhaSr);
  assert.doesNotMatch(hoje.escolha, /aria-label|aria-describedby| id=/);
});

test("G1308/G1314: com fitLarge, a letra do campo passa para o contorno, e o campo herda a mesma", () => {
  // A 100% o tamanho é o mesmo: o input herda a letra (font: inherit do Tailwind) e segue com 16 px
  // no celular (o iPhone não amplia a tela ao tocar).
  const mover = (h, size) => h.replace(`bg-white  ${size}"`, 'bg-white "').replace(/(placeholder:text-faint [^"]*)"/, `$1 ${size}"`);
  assert.equal(mover(cem(hoje.campoCabe), "text-base sm:text-sm"), MAIN.campoCabe);
  assert.equal(mover(cem(hoje.campoGrandeCabe), "text-[22px]"), MAIN.campoGrandeCabe);
  assert.match(hoje.campoCabe, /<label class="block min-w-0  @container">/);
  // Só telefone, CPF e CEP usam fitLarge.
  const tela = ler("components/checkout/CheckoutView.tsx");
  const nomes = [...tela.matchAll(/<Field\b([^]*?)\/>/g)].filter((m) => /\bfitLarge\b/.test(m[1])).map((m) => m[1].match(/name="(\w+)"/)[1]);
  assert.deepEqual(nomes.sort(), ["cep", "cpf", "phone"]);
});

test("G1288: a régua da barra em dois andares nunca liga a 100%", () => {
  assert.equal(BARRA_LETRA_GRANDE_EM, 17);
  // A barra mais estreita: 320 menos px-4 = 288 de conteúdo, letra 16.
  assert.equal(barraLetraGrande(288, 16), false);
  assert.equal(barraLetraGrande(272, 16), false);
  assert.equal(barraLetraGrande(288, 32), true);
  assert.equal(barraLetraGrande(0, 16), false);
  assert.equal(barraLetraGrande(288, 0), false);
  // A régua do CSS é a mesma: @max-[17em] nas três barras.
  for (const f of ["components/cart/CartView.tsx", "components/checkout/CheckoutView.tsx", "components/product/BuyBar.tsx"]) {
    const s = ler(f);
    assert.match(s, /lg:hidden @container/, f);
    assert.match(s, /@max-\[17em\]:flex-wrap/, f);
    assert.match(s, /useBarraFixaMedida\(/, f);
  }
});

test("G1288: a folga do fim da página a 100% é a de sempre; a medida só existe com letra grande", () => {
  const css = ler("app/globals.css");
  assert.match(
    css,
    /--barra-fixa: max\(\s*calc\(92px \+ var\(--barra-fixa-linha, 0px\) \+ max\(12px, env\(safe-area-inset-bottom\)\)\),\s*calc\(var\(--barra-fixa-medida, 0px\) \+ 12px\)\s*\);/,
  );
  assert.equal(BARRA_MEDIDA_VAR, "--barra-fixa-medida");
  const uso = ler("lib/use-barra-fixa.ts");
  // Sem letra grande a variável sai; com ela, a maior altura da barra.
  assert.match(uso, /if \(!barraLetraGrande\(largura, parseFloat\(css\.fontSize\)\)\) \{[^}]*removeProperty\(BARRA_MEDIDA_VAR\)/);
  assert.match(uso, /setProperty\(BARRA_MEDIDA_VAR, `\$\{maior\}px`\)/);
});

test("G1312: o telefone da Revisão quebra só depois do DDD", () => {
  assert.deepEqual(phoneParts("(11) 99999-9999"), ["(11)", "99999-9999"]);
  assert.deepEqual(phoneParts(maskPhone("11999999999", "")), ["(11)", "99999-9999"]);
  assert.deepEqual(phoneParts("99999"), ["99999"]);
  assert.deepEqual(phoneParts(""), [""]);
});

test("G1322/G1323: no pedido, o ponto do WhatsApp fica preso, e só o Pix vencido tem o botão largo", () => {
  const s = ler("components/checkout/OrderStatusView.tsx");
  assert.match(s, /const AGAIN_BUTTON = `\$\{BUTTON\} min-h-12 w-full text-center sm:w-auto`;/);
  assert.equal(s.match(/<Actions\b[^>]*\bwide\b/g).length, 1);
  assert.match(s, /<Actions primary=\{\{ href: "\/carrinho", label: "FAZER PEDIDO NOVO" \}\} wide \/>/);
  assert.match(s, /WhatsApp<span aria-hidden className="inline-block font-normal text-muted">\.<\/span>/);
});

test("G1328: o ADICIONAR da página do selado a 100% é o da main; com letra grande desce e cresce", () => {
  const pagina = ler("components/product/SealedDetailView.tsx");
  const ini = pagina.indexOf("<div className={`mt-3.5 ");
  const fim = pagina.indexOf("<button\n                ref={barBuyNow ? pageButton");
  assert.ok(ini > 0 && fim > ini);
  const junta = (s) => s.replace(/\s+/g, " ").trim();
  const bloco = pagina.slice(ini, fim);
  // Bloco da main f30f556a, com o flex passado para um div por dentro (o @container de fora não vale a 100%).
  const main = junta(`<div className={\`mt-3.5 flex items-stretch gap-3 lg:flex-wrap \${notice ? "" : "lg:mt-5"}\`}>
                <Stepper value={qty} onChange={setQty} max={lineCap(maxQty)} touch />
                <button
                  ref={barBuyNow ? undefined : pageButton}
                  type="button"
                  onClick={() => addToCart()}
                  aria-label={preorder ? "Garantir pré-venda" : "Adicionar ao carrinho"}
                  aria-describedby={notice ? SEALED_NOTICE_ID : undefined}
                  className="arcade-press sticker h-[52px] min-w-0 flex-1 rounded-[10px] bg-royal px-2 font-pixel text-[11px] text-white lg:h-auto lg:min-w-[220px] lg:px-6 lg:py-3.5"
                  style={{ ["--sh" as string]: "6px" }}
                >
                  {preorder ? "GARANTIR" : "ADICIONAR"}
                  <span className="max-lg:hidden">{preorder ? " PRE-VENDA" : " AO CARRINHO"}</span>
                </button>
              </div>`)
    .replace(
      'mt-3.5 flex items-stretch gap-3 lg:flex-wrap ${notice ? "" : "lg:mt-5"}`}>',
      'mt-3.5 ${notice ? "" : "lg:mt-5"}`}> <div className="flex items-stretch gap-3 lg:flex-wrap">',
    )
    .concat(" </div>");
  assert.equal(junta(a100(bloco)), main);
  assert.match(bloco, /<div className=\{`mt-3\.5 @container /);
  assert.match(bloco, /className="flex items-stretch gap-3 lg:flex-wrap @max-\[17em\]:flex-wrap"/);
  for (const c of ["h-auto", "min-h-[52px]", "basis-full", "py-3", "break-words"]) {
    assert.ok(bloco.includes(` @max-[17em]:${c}`), c);
  }
  // A 320 e 100%: Stepper 3×40+8, vão 12, botão 9×11+16+8 = 263 px < 17em (272) < bloco (320 − 2×20 = 280).
  assert.ok(3 * 40 + 8 + 12 + (9 * 11 + 16 + 8) < 17 * 16 && 17 * 16 < 320 - 40);
});
