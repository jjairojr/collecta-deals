import { freeShippingRule } from "@/lib/free-shipping";
import type { FaqItem } from "@/lib/seo";

/**
 * G1352: a frase das páginas de carta avulsa por jogo e por coleção (CategoryExtras). O llms.txt
 * leva a mesma, em "A loja".
 */
export const SINGLES_PROMISE = "Cada carta é original, conferida uma a uma e enviada em sleeve e toploader para todo o Brasil.";

/**
 * G1352: as 3 primeiras perguntas da página de cada carta (app/carta/[slug]), num lugar só. A
 * página e o llms-full.txt leem daqui, com o mesmo texto.
 */
export function singleFaq(gameLabel: string, condition: string, freeShippingMinBRL: number): FaqItem[] {
  return [
    {
      q: "A carta é original?",
      a: `Sim. Só vendemos cartas oficiais de ${gameLabel}. Cada uma é conferida à mão antes de entrar no estoque e de novo antes do envio.`,
    },
    {
      q: `O que significa condição ${condition}?`,
      a:
        condition === "NM"
          ? "Near Mint: carta sem marcas de uso visíveis, bordas e superfície íntegras, como saiu do booster."
          : "A condição descreve o estado de conservação da carta (NM, LP, MP, HP).",
    },
    {
      q: "Como é o envio?",
      a: `Carta em sleeve e toploader, embalagem rígida e envio para todo o Brasil com código de rastreio. Em Goiânia você pode retirar na loja sem frete.${freeShippingMinBRL > 0 ? ` ${freeShippingRule(freeShippingMinBRL)}` : ""}`,
    },
  ];
}
