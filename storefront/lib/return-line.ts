// G1319: a linha de pagamento e devolução logo abaixo do COMPRAR AGORA. Texto aprovado pelo
// CEO em 26/12 (gaps.md G1319), conferido palavra por palavra na política (design.md "G1319"):
// "processados pelo Mercado Pago" (/termos), "em até 7 dias corridos contados a partir do
// recebimento", "O custo do frete de retorno é por nossa conta" e, no selado, "com o lacre
// original intacto" (/politica-de-devolucao). Carta e acessório usam o mesmo texto (CEO).

export const RETURN_POLICY_PATH = "/politica-de-devolucao";

// G1362: o título e o resumo da página da política, copiados do metadata dela (o teste
// g1359-g1362 confere que são iguais). A busca "troca" ou "devolução" mostra o resumo com o link.
export const RETURN_POLICY_TITLE = "Política de devolução e trocas";
export const RETURN_POLICY_SUMMARY =
  "Devoluções, trocas e estornos na Collecta: 7 dias de arrependimento pelo CDC, produto com defeito ou diferente do anunciado, e como pedir pelo WhatsApp.";

export const RETURN_LINE_CARD =
  "Pagamento pelo Mercado Pago · Devolução em até 7 dias corridos do recebimento, com frete de retorno por nossa conta";

export const RETURN_LINE_SEALED =
  "Pagamento pelo Mercado Pago · Devolução em até 7 dias corridos do recebimento, com o lacre original intacto e frete de retorno por nossa conta";

export const RETURN_LINK_LABEL = "Ver a política";

/** O texto antes do link: o do selado tem a ressalva do lacre. */
export function returnLine(sealed: boolean): string {
  return sealed ? RETURN_LINE_SEALED : RETURN_LINE_CARD;
}
