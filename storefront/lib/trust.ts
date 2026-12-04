import { STORE } from "@/lib/store";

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

export const TRUST_STORE_PHOTO = {
  src: "/confianca/loja-fachada.jpg",
  alt: "Fachada da Collecta TCG na Galeria Badra, em Goiânia",
};

export const TRUST_FACTS = {
  store: `Loja física em ${STORE.city}: ${STORE.street}, ${STORE.building}, ${STORE.district}. Aberta todos os dias, das ${hour(STORE.opens)} às ${hour(STORE.closes)}.`,
  company: `Empresa registrada: ${STORE.legalName}, CNPJ ${STORE.cnpj}.`,
  payment: "Pagamento pelo Mercado Pago, no Pix ou no cartão.",
  shipping: "Envio pelos Correios com código de rastreio, ou retirada na loja sem frete.",
  returns: "7 dias para desistir depois de receber, com o valor devolvido.",
} as const;

function hour(hhmm: string): string {
  const [h, m] = hhmm.split(":");
  return m === "00" ? `${Number(h)}h` : `${Number(h)}h${m}`;
}
