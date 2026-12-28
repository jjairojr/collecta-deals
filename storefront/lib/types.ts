// Marketplace domain types. All prices are integers in cents (see lib/format).
// This is the design-first shape: it covers what the 5 screens render, ahead of
// the Go backend actually supplying sealed/sellers/history data.

// Internal game id from the Go backend (pokemon, onepiece, riftbound, lorcana,
// gundam, …). Kept as a string so the catalog isn't limited to the design's 3.
export type GameId = string;

export interface Game {
  id: GameId;
  name: string;
  count: number;
  hue: "pink" | "royal" | "soft";
}

export type ProductKind = "single" | "sealed" | "accessory";

export interface Seller {
  id: string;
  name: string;
  rating: number;
  sales: number;
  ships: string;
}

export interface Offer {
  seller: Seller;
  condition: string;
  price: number;
  ships: string;
}

// A single card listing (grid item + product page).
export interface Single {
  kind: "single";
  slug: string;
  sku: string;
  game: GameId;
  gameLabel: string;
  name: string;
  set: string;
  /** A sigla como está no cadastro, só quando difere de `set` ("s8b" para "S8B"):
   *  a cotação do mercado é guardada com ela. */
  recordSet?: string;
  number: string;
  variant?: string;
  condition: string;
  language: string;
  price: number;
  /** Card price in cents (at least Pix ÷ 0,90); missing = same as Pix. */
  cardPrice?: number;
  wasPrice?: number;
  qty: number;
  grade?: string;
  imageURL?: string;
  addedAt?: string;
  // G1024: the last change shown on the site (RFC3339), when the server sends it.
  siteChangedAt?: string;
  soldOut?: boolean;
  /** G1110: outra carta do catálogo tem o mesmo nome limpo. Vem de nameTies, no loadCatalog. */
  nameTie?: NameTie;
}

/** G1110: "finish" põe o acabamento no nome; "raw" deixa o nome de antes, que já diferencia. */
export type NameTie = "finish" | "set" | "raw";

export interface SingleDetail extends Single {
  rarity?: string;
  marketAvg?: number;
  seller: Seller;
  offers: Offer[];
  priceHistory: PricePoint[];
}

export interface PricePoint {
  label: string;
  value: number;
}

export interface KitOffer {
  sku: string;
  units: number;
  price: number;
  cardPrice?: number;
}

// A sealed product (booster box, ETB, etc.).
export interface Sealed {
  kind: "sealed";
  slug: string;
  sku: string;
  game: GameId;
  gameLabel: string;
  name: string;
  // Product format ("Booster Box", "Elite Trainer Box"…) and the name rewritten
  // to lead with it. Buyers search "box", never "caixa de booster".
  format?: string;
  headline?: string;
  set: string;
  meta: string;
  language?: string;
  price: number;
  // Card (installment) price in cents when it differs from the Pix price.
  cardPrice?: number;
  // Pre-order: the date (YYYY-MM-DD) shipping starts.
  shipsFrom?: string;
  // Price action (internal/api/price_actions.go): the panel Pix price in cents,
  // struck through ("de R$ 74,90 por"), and the seal. Both vanish with the action.
  wasPrice?: number;
  promo?: string;
  qty: number;
  badge?: string;
  imageURL?: string;
  featured?: boolean;
  soldOut?: boolean;
  addedAt?: string;
  // G1024: the last change shown on the site (RFC3339), when the server sends it.
  siteChangedAt?: string;
  gtin?: string;
  kits?: KitOffer[];
}

export interface SealedDetail extends Sealed {
  stockLeft: number;
  stockTotal: number;
  specs: { key: string; value: string }[];
}

// An accessory (sleeves, deckbox, playmat…): same boxy-product shape as Sealed,
// added manually by the seller with its own photo and price.
export interface Accessory extends Omit<Sealed, "kind"> {
  kind: "accessory";
}

export interface AccessoryDetail extends Omit<SealedDetail, "kind"> {
  kind: "accessory";
}

// A line in the buyer's cart. `sku` is the backend's stock key: checkout sends
// it so the order resolves to real ledger rows.
/** G1230: o preço de hoje de um item do carrinho, em centavos, como a página do produto mostra. */
export interface CartPrice {
  price: number;
  cardPrice?: number;
}

export interface CartLine {
  slug: string;
  sku: string;
  kind: ProductKind;
  name: string;
  meta: string;
  seller: string;
  price: number;
  cardPrice?: number;
  shipsFrom?: string;
  qty: number;
  /** G1162: o nome limpo da carta (cardName, o h1 da página), que separa o Foil do sem Foil. */
  title?: string;
  // Available stock — caps how many the buyer can put in the cart.
  stock?: number;
  imageURL?: string;
}
