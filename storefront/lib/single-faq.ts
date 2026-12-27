import { freeShippingRule } from "@/lib/free-shipping";
import { gradeText, graderOf, isGradedCondition } from "@/lib/grade";
import type { FaqItem } from "@/lib/seo";

/**
 * G1352: a frase das páginas de carta avulsa por jogo e por coleção (CategoryExtras). O llms.txt
 * leva a mesma, em "A loja".
 */
export const SINGLES_PROMISE = "Cada carta é original, conferida uma a uma e enviada em sleeve e toploader para todo o Brasil.";

// G1242 (design.md, texto final de 26/12): uma frase por condição. Sem "dobra": a loja não
// confirmou. Código fora da tabela cai na reserva, que lista as 5.
const CONDITION_TEXT: Record<string, string> = {
  NM: "Near Mint: carta sem marcas de uso visíveis, bordas e superfície íntegras, como saiu do booster.",
  SP: "Slightly Played: carta levemente jogada, com marcas leves de uso nas bordas ou na superfície.",
  LP: "Lightly Played: carta pouco jogada, com marcas leves de uso nas bordas ou na superfície.",
  MP: "Moderately Played: carta moderadamente jogada, com marcas de uso visíveis, como bordas gastas e riscos na superfície.",
  HP: "Heavily Played: carta muito jogada, com desgaste forte, como bordas bem gastas, riscos e marcas fortes.",
};
const CONDITION_FALLBACK = "A condição descreve o estado de conservação da carta (NM, SP, LP, MP, HP).";

// G1360 (design.md): a carta graduada (slab) tem nota, não condição. Um texto só para toda nota e
// toda empresa. Não fala da embalagem do slab: não há texto confirmado pelo Jairo.
function gradedAnswer(grader: string): string {
  return `É a nota que a ${grader}, empresa que avalia cartas, deu a esta carta, numa escala de 1 a 10. Quanto maior a nota, melhor o estado, e 10 é a máxima. A carta vem lacrada no slab da ${grader}, com a nota e o número do certificado na etiqueta. Esse número pode ser conferido no site da ${grader}. As siglas NM, SP, LP, MP e HP não valem para carta graduada.`;
}

const SHIPPING_SINGLE =
  "Carta em sleeve e toploader, embalagem rígida e envio para todo o Brasil com código de rastreio. Em Goiânia você pode retirar na loja sem frete.";
// G1360: na graduada sai "sleeve e toploader, embalagem rígida", que é da carta solta.
const SHIPPING_GRADED = "Envio para todo o Brasil com código de rastreio. Em Goiânia você pode retirar na loja sem frete.";

/**
 * G1352: as 3 primeiras perguntas da página de cada carta (app/carta/[slug]), num lugar só. A
 * página e o llms-full.txt leem daqui, com o mesmo texto. G1242 e G1360: a resposta da condição
 * é a de cada uma, e a carta graduada fala da nota.
 */
export function singleFaq(gameLabel: string, condition: string, freeShippingMinBRL: number): FaqItem[] {
  const graded = isGradedCondition(condition);
  return [
    {
      q: "A carta é original?",
      a: `Sim. Só vendemos cartas oficiais de ${gameLabel}. Cada uma é conferida à mão antes de entrar no estoque e de novo antes do envio.`,
    },
    graded
      ? { q: `O que significa ${gradeText(condition)}?`, a: gradedAnswer(graderOf(condition)) }
      : { q: `O que significa condição ${condition}?`, a: CONDITION_TEXT[condition] ?? CONDITION_FALLBACK },
    {
      q: "Como é o envio?",
      a: `${graded ? SHIPPING_GRADED : SHIPPING_SINGLE}${freeShippingMinBRL > 0 ? ` ${freeShippingRule(freeShippingMinBRL)}` : ""}`,
    },
  ];
}
