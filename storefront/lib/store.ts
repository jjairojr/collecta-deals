export const STORE = {
  name: "Collecta TCG",
  legalName: "COLLECTA COLECIONAVEIS LTDA",
  cnpj: "68.804.333/0001-07",
  email: "tcgcollecta@gmail.com",
  street: "Rua 10, 163, Loja 03",
  building: "Galeria Badra",
  district: "Setor Oeste",
  city: "Goiânia",
  state: "GO",
  cep: "74120-020",
  country: "BR",
  phone: "+55 62 99339-9980",
  phoneDigits: "5562993399980",
  instagram: "https://www.instagram.com/tcgcollecta",
  instagramHandle: "@tcgcollecta",
  facebook: "https://www.facebook.com/profile.php?id=61594894131382",
  ligaStore: "https://www.ligacollectatcg.com.br/",
  mypcards: "https://mypcards.com/CollectaTCG",
} as const;

/**
 * Os jogos que a loja vende, para os textos fixos (home, /sobre, /loja e llms.txt). Até
 * 11/12/2026 eles prometiam Lorcana e Gundam, sem nenhum produto no site. Jogo novo em
 * estoque entra aqui; as listas seguem o catálogo sozinhas (lib/stock-words.ts).
 */
export const STORE_GAMES = "Pokémon, One Piece Card Game e Riftbound";

/**
 * Horário da loja física, passado pelo Jairo em 09/12/2026: seg a sex 13h às 20h,
 * sábado 13h às 22h, domingo 10h às 22h. Único lugar do site com o horário.
 */
export const STORE_HOURS = [
  {
    label: "Segunda a sexta",
    short: "seg a sex",
    days: ["Segunda", "Terça", "Quarta", "Quinta", "Sexta"],
    schemaDays: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
    opens: "13:00",
    closes: "20:00",
  },
  { label: "Sábado", short: "sáb", days: ["Sábado"], schemaDays: ["Saturday"], opens: "13:00", closes: "22:00" },
  { label: "Domingo", short: "dom", days: ["Domingo"], schemaDays: ["Sunday"], opens: "10:00", closes: "22:00" },
] as const;

/** "13:00" vira "13h"; "13:30" vira "13h30". */
export function hourLabel(hhmm: string): string {
  const [h, m] = hhmm.split(":");
  return m === "00" ? `${Number(h)}h` : `${Number(h)}h${m}`;
}

/** "13h às 20h" */
export function openRange(h: { opens: string; closes: string }): string {
  return `${hourLabel(h.opens)} às ${hourLabel(h.closes)}`;
}

/** "seg a sex, 13h às 20h", "sáb, 13h às 22h", "dom, 10h às 22h" */
export const STORE_HOURS_PARTS = STORE_HOURS.map((h) => `${h.short}, ${openRange(h)}`);

/** "seg a sex, 13h às 20h; sáb, 13h às 22h; dom, 10h às 22h" */
export const STORE_HOURS_TEXT = STORE_HOURS_PARTS.join("; ");

/** Uma linha por dia da semana, de segunda a domingo. */
export const STORE_HOURS_BY_DAY = STORE_HOURS.flatMap((h) =>
  h.days.map((day) => ({ day, opens: h.opens, closes: h.closes })),
);

export const STORE_PROFILES = [STORE.instagram, STORE.facebook, STORE.ligaStore, STORE.mypcards];

// Lote 272: 2 dias úteis, o normal dos pedidos marcados enviados desde 01/12 (16 de 26
// passaram de 1 dia útil). Muda junto /frete, llms, a caixa Entrega, o JSON-LD e a previsão.
export const SHIPPING = {
  handlingDays: [0, 2],
} as const;

/** "2 dias úteis": o prazo para postar. O da entrega não tem número fixo: só a cotação do CEP diz. */
export const HANDLING_LABEL = `${SHIPPING.handlingDays[1]} ${Number(SHIPPING.handlingDays[1]) === 1 ? "dia útil" : "dias úteis"}`;

/** O endereço sem o CEP, para conferir e não para chegar. */
export const STORE_ADDRESS_SHORT = `${STORE.street}, ${STORE.building}, ${STORE.district}, ${STORE.city} - ${STORE.state}`;
export const STORE_ADDRESS_LINE = `${STORE_ADDRESS_SHORT}, CEP ${STORE.cep}`;

const mapsQuery = encodeURIComponent(`Rua 10, 163, ${STORE.district}, ${STORE.city} - ${STORE.state}, ${STORE.cep}`);

// O perfil da loja no Google, e não o prédio: pelo endereço o mapa abre uma lista de vizinhos.
// É o mesmo código do pedido de avaliação (internal/postsale/review.go).
const GOOGLE_PLACE_ID = "ChIJX--oWxLxXpMRphppk_hcU48";

export const STORE_MAPS_URL = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(STORE.name)}&query_place_id=${GOOGLE_PLACE_ID}`;
export const STORE_MAPS_EMBED_URL = `https://www.google.com/maps?q=${mapsQuery}&output=embed`;
export const STORE_WHATSAPP_URL = `https://wa.me/${STORE.phoneDigits}`;

/**
 * The store's WhatsApp number for wa.me links, always with the country code
 * (wa.me needs it). NEXT_PUBLIC_WHATSAPP can override it, but a number saved
 * without the 55 (as it was on Vercel: 62993399980) gets it added, and anything
 * that is not a Brazilian number falls back to STORE.phoneDigits.
 */
export function storeWhatsAppDigits(): string {
  const raw = (process.env.NEXT_PUBLIC_WHATSAPP ?? "").replace(/\D/g, "");
  if (raw.length === 10 || raw.length === 11) {
    return `55${raw}`;
  }
  if (raw.startsWith("55") && (raw.length === 12 || raw.length === 13)) {
    return raw;
  }
  return STORE.phoneDigits;
}

// G968: `thumb` é a foto da grade da /loja (WebP de 480 px, ~13-28 KB). `src` segue a
// original, que o og:image e o twitter da /loja usam.
export const STORE_PHOTOS = [
  { src: "/loja/fachada.jpg", thumb: "/loja/fachada-480.webp", alt: "Fachada rosa da Collecta TCG na Galeria Badra, Setor Oeste, Goiânia", width: 957, height: 1200 },
  { src: "/loja/interior.jpg", thumb: "/loja/interior-480.webp", alt: "Interior da Collecta TCG com vitrines de cartas, geladeira e mesas de jogo", width: 960, height: 1200 },
  { src: "/loja/balcao.jpg", thumb: "/loja/balcao-480.webp", alt: "Balcão da Collecta TCG com jogos de tabuleiro e área Play Game", width: 956, height: 1200 },
] as const;
