import { STORE, STORE_HOURS_TEXT } from "@/lib/store";

/**
 * Bloco "Tá com dúvida se somos confiáveis?" do carrinho e do checkout.
 *
 * Só entra aqui o que dá para conferir:
 * - os Reels são do @tcgcollecta, gravados na loja (aberturas e produto real);
 *   a miniatura fica em public/confianca, leve, e o toque abre o Reel no Instagram;
 * - endereço, horário e CNPJ vêm de lib/store.ts (o CNPJ está ativo na Receita,
 *   com o mesmo endereço da loja);
 * - pagamento pelo Mercado Pago e envio com rastreio já são o que o checkout faz;
 * - os 7 dias de arrependimento e o reembolso estão em /politica-de-devolucao.
 */

export interface TrustVideo {
  /** Código do Reel no Instagram (vai no evento de medição). */
  id: string;
  href: string;
  thumb: string;
  label: string;
}

function reel(id: string, label: string): TrustVideo {
  return {
    id,
    href: `https://www.instagram.com/reel/${id}/`,
    thumb: `/confianca/reel-${id}.jpg`,
    label,
  };
}

export const TRUST_VIDEOS: TrustVideo[] = [
  reel("DgXsnSrz862", "Abertura de One Piece na loja"),
  reel("DgaQUKhTu1j", "Batalha de booster na mesa da loja"),
  reel("Dgc1K8_z9oC", "Coin bag de 30 anos aberta na loja"),
  reel("DczAeW2TaUH", "Exclusivos de One Piece no estoque"),
];

export const TRUST_FACTS = {
  store: `Loja física em ${STORE.city}: ${STORE.street}, ${STORE.building}, ${STORE.district}. Horário: ${STORE_HOURS_TEXT}.`,
  company: `Empresa registrada: ${STORE.legalName}, CNPJ ${STORE.cnpj}.`,
  payment: "Pagamento pelo Mercado Pago, no Pix ou no cartão.",
  shipping: "Envio para todo o Brasil com código de rastreio, ou retirada na loja sem frete.",
  returns: "7 dias para desistir depois de receber, com o valor devolvido.",
  // G812 (design.md 19/12 T3, versão leve): as linhas curtas embaixo do COMPRAR AGORA.
  // As mesmas palavras de cima e de /politica-de-devolucao (7 dias corridos; selado com lacre).
  returnsSealed: "7 dias para desistir depois de receber, com o lacre intacto.",
  returnsItem: "7 dias para desistir depois de receber.",
  short: `Loja física em ${STORE.city} · CNPJ ${STORE.cnpj}`,
} as const;

