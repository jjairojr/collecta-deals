import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const aviso = ler("components/cart/CartToast.tsx");

// Lote 55 (G168, G703): o aviso do carrinho sai de cima dos botões.
test("só o mouse mexendo em cima segura o aviso aberto: nem o toque do iPhone, nem o mouse parado", () => {
  assert.match(aviso, /if \(e\.pointerType === "mouse" && \(e\.movementX !== 0 \|\| e\.movementY !== 0\)\) \{\s+setHover\(true\);/);
  assert.equal(aviso.match(/setHover\(true\)/g).length, 1);
  assert.doesNotMatch(aviso, /onPointerEnter/);
  assert.match(aviso, /onPointerLeave=\{\(\) => setHover\(false\)\}/);
  assert.doesNotMatch(aviso, /onMouse(Enter|Leave)/);
});

const { besideButtons, overPhotos, underMenu } = await import("../lib/toast-place.ts");

// Um cartão de 390 px de largura: foto de 237 px, nome e preço, botão de 44 px, 16 px até o de baixo.
const cartao = (topo) => ({
  photo: { top: topo, bottom: topo + 237 },
  button: { top: topo + 350, bottom: topo + 394 },
});
const tela = { top: 65, bottom: 699 };
const ALTURA = 145;
const lugar = (topo, comFileiraDeBaixo = true, height = ALTURA) =>
  overPhotos({
    screen: tela,
    height,
    ...cartao(topo),
    nextPhoto: comFileiraDeBaixo ? cartao(topo + 424).photo : undefined,
  });

test("lista: no fim das fotos da fileira tocada, se couber inteiro", () => {
  assert.equal(lugar(100), 100 + 237 - 8 - ALTURA);
});

test("lista: com a foto tocada fora da tela, no começo das fotos da fileira de baixo", () => {
  assert.equal(lugar(-100), -100 + 424 + 8);
  // A faixa que fica presa no alto conta: embaixo dela o aviso não aparece inteiro.
  assert.equal(lugar(-12), -12 + 424 + 8);
});

test("lista: sem fileira de baixo na tela, logo acima do botão; sem lugar nenhum, no pé da tela", () => {
  assert.equal(lugar(-100, false), -100 + 350 - 12 - ALTURA);
  assert.equal(lugar(-300, false), null);
});

test("lista: em qualquer altura da tela, o aviso não cobre botão nenhum e aparece inteiro", () => {
  for (let topo = -393; topo < 690; topo++) {
    for (const height of [74, ALTURA]) {
      const y = lugar(topo, true, height);
      if (y === null) {
        continue;
      }
      assert.ok(y >= tela.top + 8 && y + height <= tela.bottom - 8, `topo ${topo}: ${y}`);
      for (const fileira of [topo - 424, topo, topo + 424]) {
        const { button } = cartao(fileira);
        assert.ok(y + height <= button.top || y >= button.bottom, `topo ${topo}: cobre o botão em ${button.top}`);
      }
    }
  }
});

test("lista: aviso mais alto que a foto não sobe até os botões da fileira de cima", () => {
  assert.notEqual(overPhotos({ screen: tela, height: 240, ...cartao(300), nextPhoto: undefined }), 300 + 237 - 8 - 240);
});

test("o cartão diz qual botão foi tocado, e a oferta aparece no mesmo lugar", () => {
  const card = ler("components/SingleCard.tsx");
  assert.ok(card.indexOf('toastNear({ where: "photos"') > card.indexOf("await stockNow("));
  assert.ok(card.indexOf('toastNear({ where: "photos"') < card.indexOf("if (add("));
  assert.match(card, /<div data-foto /);
  assert.match(aviso, /toastNear\(lastAdded\.spot\);\s+\}\s+if \(add\(sealedToCartLine/);
});

test("banner, pop-up e a oferta do carrinho seguem no pé da tela, acima da barra fixa", () => {
  for (const f of ["components/home/HeroCarousel.tsx", "components/promo/ExitPopup.tsx", "components/cart/CartKitOffer.tsx"]) {
    assert.doesNotMatch(ler(f), /toastNear/, f);
  }
  assert.match(aviso, /footClassName="bottom-\[calc\(1rem\+var\(--barra-fixa,0px\)\)\]"/);
});

test("o carrinho mudou em outra aba ou na volta do pagamento: o aviso fecha, e não muda sozinho", () => {
  const cart = ler("lib/cart.tsx");
  assert.match(cart, /setLines\(saved\);\s+\/\/[^\n]+\s+setLastAdded\(null\);/);
  // O número do aviso não recomeça depois disso: com número repetido a oferta não seria contada.
  assert.match(cart, /taps\.current \+= 1;/);
  assert.match(cart, /nonce: taps\.current,/);
});

test("página da carta: 12 px embaixo do COMPRAR AGORA, ou 12 px em cima do ADICIONAR", () => {
  const botoes = (topo) => ({ first: { top: topo, bottom: topo + 46 }, last: { top: topo + 58, bottom: topo + 110 } });
  const y = (topo, screen = tela) => besideButtons({ screen, height: ALTURA, ...botoes(topo) });
  assert.equal(y(300), 300 + 110 + 12);
  assert.equal(y(500), 500 - 12 - ALTURA);
  // Com os botões à vista, sempre há um dos dois lugares, também no iPhone SE (320x568).
  for (const screen of [tela, { top: 65, bottom: 568 }]) {
    for (let topo = screen.top; topo + 110 <= screen.bottom; topo++) {
      assert.notEqual(y(topo, screen), null, `${screen.bottom}: ${topo}`);
    }
  }
  assert.match(
    ler("components/product/SingleDetailView.tsx"),
    /toastNear\(\{ where: "buttons", first: addButton\.current, last: buyButton\.current \}\);\s+\}\s+\/\/[^\n]+\s+const added = /,
  );
});

test("selado, com a página rolada: o pé só se estiver livre; senão, no alto, por cima do preço e nunca dos botões", () => {
  // Kit 6 a 320x568 e a 1366x650. `y0` é o alto do ADICIONAR; o COMPRAR AGORA começa 64 px abaixo.
  for (const { menu, alto, height, preco } of [
    { menu: 65, alto: 568, height: 129, preco: 170 },
    { menu: 0, alto: 650, height: 110, preco: 324 },
  ]) {
    const lugar = (y0, barra = 0) => {
      const first = { top: y0 - preco, bottom: y0 - preco + 22 };
      const button = { top: y0, bottom: y0 + 52 };
      const last = { top: y0 + 64, bottom: y0 + 116 };
      const foot = alto - 16 - barra;
      return { y: underMenu({ screen: { top: menu, bottom: alto }, height, first, button, last, foot }), first, button, last, foot };
    };
    let porCimaDoPreco = 0;
    for (let y0 = alto; y0 > menu; y0--) {
      const { y, first, button, last, foot } = lugar(y0);
      if (y === null) {
        assert.ok(foot - height >= last.bottom, `${alto}: o pé cobre o COMPRAR AGORA em ${last.top}`);
        continue;
      }
      assert.ok(y + height <= button.top - 8, `${alto}: cobre o ADICIONAR em ${y0}`);
      porCimaDoPreco += y < first.bottom && y + height > first.top ? 1 : 0;
    }
    assert.ok(porCimaDoPreco > 0);
    // O pé sobe com a barra fixa: na mesma altura ele deixa de estar livre, e vale o alto.
    const y0 = alto - 16 - height - 116;
    assert.equal(lugar(y0).y, null);
    assert.equal(lugar(y0, 104).y, menu + 8);
  }
  assert.match(ler("components/cart/ToastBox.tsx"), /onPage && spot\?\.where === "top" \? "border-brand"/);
});

test("selado e acessório: no alto, sem cobrir do preço ao COMPRAR AGORA; com a página rolada, no pé da tela", () => {
  // Medidas do Kit 6, com a página no topo: fim do menu, preço e fim do COMPRAR AGORA.
  for (const [menu, preco, fim, alto] of [
    [215, 439, 725, 568],
    [221, 419, 669, 652],
    [221, 426, 676, 740],
    [226, 424, 677, 699],
    [226, 446, 699, 844],
    [205, 552, 998, 900],
  ]) {
    for (const height of [74, 93, 112, 131]) {
      const y = underMenu({ screen: { top: menu, bottom: alto }, height, first: { top: preco, bottom: preco + 22 }, button: { top: fim - 116, bottom: fim - 64 }, last: { top: fim - 52, bottom: fim }, foot: alto - 16 });
      assert.equal(y, menu + 8);
      assert.ok(y + height < preco, `${alto}: ${height}`);
    }
  }
  const rolada = { screen: { top: 65, bottom: 699 }, height: 74, first: { top: 124, bottom: 146 }, button: { top: 261, bottom: 313 }, last: { top: 325, bottom: 377 }, foot: 683 };
  assert.equal(underMenu(rolada), null);
  const tela = ler("components/product/SealedDetailView.tsx");
  assert.match(tela, /\n    if \(origin !== BAR_LIST\) \{\s+toastNear\(\{ where: "top", first: priceTag\.current, button: pageButton\.current, last: buyButton\.current \}\);/);
});
