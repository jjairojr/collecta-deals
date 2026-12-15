/**
 * Onde o aviso do carrinho aparece (lote 55, G168 e G703): sem ficar em cima de nenhum botão
 * de compra. Aqui só a conta, em pontos da tela.
 */
export interface Band {
  top: number;
  bottom: number;
}

export interface PlaceInput {
  /** O que se vê da página: do cabeçalho preso até o fim da tela. */
  screen: Band;
  /** A altura do aviso. */
  height: number;
}

/** A folga até a beira da tela e até a beira da foto. */
const SLACK = 8;
/** A distância até o botão. */
const GAP = 12;

const fits = (y: number, { screen, height }: PlaceInput) =>
  y >= screen.top + SLACK && y + height <= screen.bottom - SLACK;

/**
 * Lista de cartas: em cima das fotos, entre uma fileira de botões e a outra. Vale o primeiro
 * que couber inteiro: o fim das fotos da fileira tocada, o começo das fotos da fileira de
 * baixo, logo acima do botão. Nulo: nenhum coube, e o aviso fica no pé da tela.
 */
export function overPhotos(input: PlaceInput & { button: Band; photo: Band; nextPhoto?: Band }): number | null {
  const { button, photo, nextPhoto, height } = input;
  const inPhoto = photo.bottom - SLACK - height;
  const places = [
    // Mais alto que a foto, ele chegaria nos botões da fileira de cima.
    ...(inPhoto >= photo.top ? [inPhoto] : []),
    ...(nextPhoto ? [nextPhoto.top + SLACK] : []),
    button.top - GAP - height,
  ];
  return places.find((y) => fits(y, input)) ?? null;
}

/**
 * Página da carta: embaixo dos botões de compra ou, se não couber, em cima deles. `first` é o
 * ADICIONAR e `last` o COMPRAR AGORA, que fica logo abaixo e também não pode ser coberto.
 */
export function besideButtons(input: PlaceInput & { first: Band; last: Band }): number | null {
  const { first, last, height } = input;
  return [last.bottom + GAP, first.top - GAP - height].find((y) => fits(y, input)) ?? null;
}

/**
 * Página de produto, no celular e no computador (G703): no alto, logo abaixo do menu, em cima
 * da foto, sem cobrir do preço (`first`) ao COMPRAR AGORA (`last`). Com a página rolada, se ali
 * não dá, vale o pé da tela, quando ele fica livre do COMPRAR AGORA (`foot` é onde o aviso do pé
 * termina). Se nem isso, volta para o alto, por cima do preço, que a pessoa já viu, mas nunca do
 * ADICIONAR (`button`). Nulo: o pé da tela.
 */
export function underMenu(input: PlaceInput & { first: Band; button: Band; last: Band; foot: number }): number | null {
  const { screen, first, button, last, foot, height } = input;
  const y = screen.top + SLACK;
  if (!fits(y, input)) {
    return null;
  }
  const free = y + height <= first.top - SLACK || y >= last.bottom + SLACK;
  const footFree = foot - height >= last.bottom;
  return free || (!footFree && y + height <= button.top - SLACK) ? y : null;
}
