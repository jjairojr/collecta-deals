import { absoluteURL, siteURL } from "@/lib/site";
import { JAPANESE, languageKey } from "@/lib/card-language";
import { freeShippingRule, shipsFree } from "@/lib/free-shipping";
import { promisedDate } from "@/lib/preorder";
import { feedID, maker } from "@/lib/product-id";
import { listingPhotoURL, ownPhotoURL } from "@/lib/photo";
import { collectionOf, contentsOf, setLabelOf } from "@/lib/sealed-guide";
import { SHIPPING, STORE, STORE_HOURS, STORE_MAPS_URL, STORE_PROFILES } from "@/lib/store";
import type { Accessory, KitOffer, Sealed, Single } from "@/lib/types";
import { productRatingJsonLd, type ProductReviews } from "@/lib/avaliacoes";
import { storeClosedDays } from "@/lib/christmas";
import { cardProductName } from "@/lib/card-name";
import { feedGtin } from "@/lib/gtin";

const ORGANIZATION_ID = `${siteURL}/#organization`;
const STORE_ID = `${siteURL}/#loja`;

function postalAddress() {
  return {
    "@type": "PostalAddress",
    streetAddress: `${STORE.street}, ${STORE.building}`,
    addressLocality: STORE.city,
    addressRegion: STORE.state,
    postalCode: STORE.cep,
    addressCountry: STORE.country,
  };
}

/** The store-wide shipping rule for Google (Organization.hasShippingService; lote 167, G539,
 * CEO 13/12): from the server's minimum up, the cheapest option the CEP gets ships free to the
 * whole of Brazil, with no ceiling (internal/api/orders.go, applyFreeShipping). Below it the
 * freight depends on the CEP, so there is no condition for it: Google's spec lets a policy list
 * only the free one. A product offer from the minimum up keeps its own shippingDetails, which
 * Google ranks above this; below the minimum the offer has none (see shippingDetails).
 * Undefined without a minimum on the server: no rule, no markup. */
export function shippingService(freeShippingMinBRL: number) {
  if (!(freeShippingMinBRL > 0)) {
    return undefined;
  }
  return {
    "@type": "ShippingService",
    name: "Frete grátis",
    description: `${freeShippingRule(freeShippingMinBRL)} As outras opções e as compras abaixo do mínimo pagam o frete calculado pelo CEP no checkout.`,
    fulfillmentType: "https://schema.org/FulfillmentTypeDelivery",
    handlingTime: { "@type": "ServicePeriod", duration: days(SHIPPING.handlingDays) },
    shippingConditions: {
      "@type": "ShippingConditions",
      shippingDestination: { "@type": "DefinedRegion", addressCountry: "BR" },
      orderValue: { "@type": "MonetaryAmount", minValue: freeShippingMinBRL, currency: "BRL" },
      shippingRate: { "@type": "MonetaryAmount", value: 0, currency: "BRL" },
    },
  };
}

export function organizationJsonLd(freeShippingMinBRL = 0) {
  const shipping = shippingService(freeShippingMinBRL);
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": ORGANIZATION_ID,
    name: "Collecta",
    legalName: STORE.legalName,
    taxID: STORE.cnpj,
    url: siteURL,
    logo: absoluteURL("/mascot.png"),
    telephone: STORE.phone,
    address: postalAddress(),
    sameAs: STORE_PROFILES,
    hasMerchantReturnPolicy: returnPolicy(),
    ...(shipping ? { hasShippingService: shipping } : {}),
    contactPoint: {
      "@type": "ContactPoint",
      telephone: STORE.phone,
      contactType: "customer service",
      areaServed: "BR",
      availableLanguage: "Portuguese",
    },
  };
}

export function storeJsonLd(today?: string) {
  // Lote 276: dia fechado (25/12) para o Google, com 00:00 a 00:00 como pede a regra dele.
  const closed = storeClosedDays(today);
  return {
    "@context": "https://schema.org",
    "@type": ["Store", "HobbyShop"],
    "@id": STORE_ID,
    name: STORE.name,
    description:
      "Loja de card games em Goiânia com produto selado, cartas avulsas e acessórios, mesas para jogar e torneios semanais: com premiação, gratuitos e 4fun.",
    url: absoluteURL("/loja"),
    // Sem image até haver foto real: as imagens de /loja são projeto em 3D.
    logo: absoluteURL("/mascot.png"),
    telephone: STORE.phone,
    address: postalAddress(),
    hasMap: STORE_MAPS_URL,
    priceRange: "$$",
    currenciesAccepted: "BRL",
    paymentAccepted: "Pix, cartão de crédito, cartão de débito",
    openingHoursSpecification: STORE_HOURS.map((h) => ({
      "@type": "OpeningHoursSpecification",
      dayOfWeek: [...h.schemaDays],
      opens: h.opens,
      closes: h.closes,
    })),
    ...(closed.length > 0
      ? {
          specialOpeningHoursSpecification: closed.map((day) => ({
            "@type": "OpeningHoursSpecification",
            validFrom: day,
            validThrough: day,
            opens: "00:00",
            closes: "00:00",
          })),
        }
      : {}),
    sameAs: STORE_PROFILES,
    parentOrganization: { "@id": ORGANIZATION_ID },
    areaServed: ["Goiânia", "Brasil"],
  };
}

export function webSiteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Collecta",
    url: siteURL,
    inLanguage: "pt-BR",
  };
}

function returnPolicy() {
  return {
    "@type": "MerchantReturnPolicy",
    applicableCountry: "BR",
    returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
    merchantReturnDays: 7,
    returnMethod: "https://schema.org/ReturnByMail",
    returnFees: "https://schema.org/FreeReturn",
    merchantReturnLink: absoluteURL("/politica-de-devolucao"),
  };
}

function days(range: readonly [number, number]) {
  return { "@type": "QuantitativeValue", minValue: range[0], maxValue: range[1], unitCode: "DAY" };
}

// The checkout makes one option free for the whole of Brazil (the cheapest one the CEP
// gets) once the products reach freeShippingMinBRL
// (internal/api/orders.go, applyFreeShipping), and the offer
// price here is the Pix one, the lowest: an offer from it up ships free on its own, with no
// ceiling since lote 163. Below it the freight depends on the buyer's CEP (R$ 13,76 to
// Goiânia and R$ 35,12 to Manaus in the QA quote of 13/12), so no single rate is true: the offer leaves shippingDetails out and
// Google falls back to the Merchant Center shipping settings.
export function shippingDetails(priceCents: number, freeShippingMinBRL: number) {
  if (!shipsFree(freeShippingMinBRL, priceCents)) {
    return undefined;
  }
  return {
    "@type": "OfferShippingDetails",
    shippingLabel: "Frete grátis",
    shippingRate: {
      "@type": "MonetaryAmount",
      value: 0,
      currency: "BRL",
    },
    shippingDestination: { "@type": "DefinedRegion", addressCountry: "BR" },
    deliveryTime: {
      "@type": "ShippingDeliveryTime",
      handlingTime: days(SHIPPING.handlingDays),
      // No transitTime: it depends on the buyer's CEP (PAC quotes go from 4 to 20 days),
      // and Google only recommends it.
    },
  };
}

// G1134: pré-venda só com data que ainda vale; passada a data, em estoque. Sem unidade, esgotado.
function availability(soldOut?: boolean, shipsFrom?: string): string {
  if (soldOut) {
    return "https://schema.org/OutOfStock";
  }
  return promisedDate(shipsFrom) ? "https://schema.org/PreOrder" : "https://schema.org/InStock";
}

/** G1134: nunca em estoque sem unidade. */
function noUnits(item: { soldOut?: boolean; qty?: number }): boolean {
  return Boolean(item.soldOut) || (item.qty !== undefined && item.qty <= 0);
}

function offerJsonLd(
  path: string,
  priceCents: number,
  itemCondition: string,
  freeShippingMinBRL: number,
  soldOut?: boolean,
  shipsFrom?: string,
) {
  return {
    "@type": "Offer",
    url: absoluteURL(path),
    priceCurrency: "BRL",
    price: (priceCents / 100).toFixed(2),
    availability: availability(soldOut, shipsFrom),
    availabilityStarts: promisedDate(shipsFrom),
    itemCondition,
    seller: { "@id": ORGANIZATION_ID },
    shippingDetails: shippingDetails(priceCents, freeShippingMinBRL),
    hasMerchantReturnPolicy: returnPolicy(),
  };
}

export function productOpenGraph(path: string, imageURL?: string) {
  return {
    type: "website" as const,
    url: absoluteURL(path),
    siteName: "Collecta",
    locale: "pt_BR",
    images: imageURL ? [imageURL] : undefined,
  };
}

/**
 * G1104: o cartão do link segue a imagem. Sem imagem, "summary" (o pequeno); com imagem,
 * "summary_large_image", como o layout já põe nas outras páginas.
 */
export function productTwitter(imageURL?: string) {
  return { card: imageURL ? ("summary_large_image" as const) : ("summary" as const) };
}

/**
 * G1094: a foto da carta no og:image e no JSON-LD, pelo /foto do site, como no selado e no
 * acessório. A tela segue com o endereço de sempre, que passa pelo otimizador de imagens.
 */
export function singleSharePhoto(item: Pick<Single, "imageURL">): string | undefined {
  return ownPhotoURL(item.imageURL);
}

/** A imagem padrão do site (app/opengraph-image.tsx, 1200x630), a mesma do Article. */
export const SITE_SHARE_IMAGE = "/opengraph-image";

/**
 * G1202: a carta sem foto (sem imageURL, ou com a arte em 404 tirada pelo withCardArt) ia
 * sem og:image e sem image no JSON-LD, e o rastreio do Google marcava "imagem quebrada".
 * Na página ela leva a imagem padrão do site, nunca vazio. O feed segue com o
 * singleSharePhoto: sem foto, a carta fica fora dele, sem imagem genérica.
 */
export function singlePagePhoto(item: Pick<Single, "imageURL">): string {
  return singleSharePhoto(item) ?? SITE_SHARE_IMAGE;
}

/** `reviews`: só com avaliação real da carta (lote 257); sem ela, nenhum campo de nota. */
// G1193: a carta esgotada aponta, no isSimilarTo, a versão à venda do botão (otherVersion).
// A oferta não muda.
export function singleProductJsonLd(
  item: Single,
  freeShippingMinBRL = 0,
  reviews?: ProductReviews | null,
  forSale?: Single,
) {
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    // G1018 R1 e G1028: a slab leva a nota no nome, na ordem do h1. G1110: o h1 limpo, com a
    // coleção e o jogo.
    name: cardProductName(item),
    sku: feedID(item.slug),
    description: `Carta ${item.name} (${item.number}) de ${item.gameLabel}, set ${item.set}${item.variant ? `, versão ${item.variant}` : ""}, condição ${item.condition}.`,
    image: absoluteURL(singlePagePhoto(item)),
    brand: { "@type": "Brand", name: maker(item.game, item.gameLabel) },
    category: "Trading Card Game",
    // A slab carries its grade (grader + note) as a property; the condition stays
    // UsedCondition like every single, since the card itself is not new stock.
    additionalProperty: singleProperties(item),
    offers: offerJsonLd(
      `/carta/${item.slug}`,
      item.price,
      "https://schema.org/UsedCondition",
      freeShippingMinBRL,
      item.soldOut,
    ),
    ...productRatingJsonLd(reviews),
    ...(item.soldOut && forSale
      ? {
          isSimilarTo: {
            "@type": "Product",
            name: cardProductName(forSale),
            url: absoluteURL(`/carta/${forSale.slug}`),
          },
        }
      : {}),
  };
}

// G1080: a condição (NM, MP…) vai sempre como campo. Na carta graduada a condição já
// é a nota ("PSA 10"), que sai como Graduação, sem repetir. O idioma só entra quando
// o cadastro tem: a marca JP da versão (a mesma do "· Japonês" da página) ou o campo
// de idioma. Nunca é deduzido do nome nem da coleção (G104).
function singleProperties(item: Single) {
  const language = languageKey(item) === "JP" ? JAPANESE : item.language?.trim();
  const props = [
    ...(item.grade ? property("Graduação", item.grade) : property("Condição", item.condition?.trim())),
    ...property("Idioma", language),
  ];
  return props.length > 0 ? props : undefined;
}

function property(name: string, value: string | undefined) {
  return value ? [{ "@type": "PropertyValue", name, value }] : [];
}

export function sealedProductJsonLd(item: Sealed, freeShippingMinBRL = 0, reviews?: ProductReviews | null) {
  const collection = collectionOf(item);
  const contents = contentsOf(item);
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: item.name,
    alternateName: setLabelOf(item),
    sku: feedID(item.slug),
    gtin: feedGtin(item.gtin),
    description: [
      `${item.name} — produto selado de ${item.gameLabel}${item.language ? ` em ${item.language}` : ""}, lacre original.`,
      contents ? `O que vem: ${contents}` : "",
      collection?.summary ?? "",
    ]
      .filter(Boolean)
      .join(" "),
    releaseDate: collection?.released,
    additionalProperty: [
      ...property("Formato", item.format),
      ...property("Idioma", item.language),
      ...property("Coleção", collection?.name),
    ],
    image: item.imageURL ? absoluteURL(listingPhotoURL(item.slug, item.imageURL)!) : undefined,
    brand: { "@type": "Brand", name: maker(item.game, item.gameLabel) },
    category: "Trading Card Game",
    offers: withKitOffers(
      offerJsonLd(
        `/selado/${item.slug}`,
        item.price,
        "https://schema.org/NewCondition",
        freeShippingMinBRL,
        noUnits(item),
        item.shipsFrom,
      ),
      item,
      freeShippingMinBRL,
    ),
    ...productRatingJsonLd(reviews),
  };
}

// Kits (N units of the same product, with their own price) are extra offers on
// the same page. Google documents ProductGroup variants only for size, colour and
// the like, not quantity, so each kit is an Offer with eligibleQuantity and its
// total price; the single unit stays the first offer, the price the page leads with.
function withKitOffers(
  unit: ReturnType<typeof offerJsonLd>,
  item: { slug: string; qty?: number; kits?: KitOffer[]; soldOut?: boolean; shipsFrom?: string },
  freeShippingMinBRL: number,
) {
  const kits = item.kits ?? [];
  if (kits.length === 0) {
    return unit;
  }
  return [
    unit,
    ...kits.map((k) => ({
      ...offerJsonLd(
        `/selado/${item.slug}`,
        k.price,
        "https://schema.org/NewCondition",
        freeShippingMinBRL,
        // A kit needs `units` in stock: with fewer left, only the single unit sells.
        item.soldOut || (item.qty !== undefined && item.qty < k.units),
        item.shipsFrom,
      ),
      name: `Kit com ${k.units} unidades`,
      sku: feedID(`${item.slug}-kit${k.units}`),
      eligibleQuantity: { "@type": "QuantitativeValue", value: k.units, unitCode: "C62" },
    })),
  ];
}

// Accessory makers, matched at the start of the product name. Unknown maker: no
// brand at all, rather than naming the store as the brand of a third-party product.
const ACCESSORY_BRANDS = ["Central", "The One", "Ultra Pro", "Dragon Shield", "KMC", "Gamegenic", "Ultimate Guard", "BCW", "Katana", "GEM"];

// The product name says only "GEM"; the maker's own site uses the full name.
const FULL_BRAND: Record<string, string> = { GEM: "GEM Acessórios" };

/** Accessories only: "GEM Pack" and "Gem Badge" are sealed Pokémon products, not from this maker. */
export function accessoryBrand(item: { kind: string; name: string }): string | undefined {
  if (item.kind !== "accessory") {
    return undefined;
  }
  const n = item.name.trim().toLowerCase();
  const brand = ACCESSORY_BRANDS.find((b) => n.startsWith(b.toLowerCase() + " ") || n === b.toLowerCase());
  return brand && (FULL_BRAND[brand] ?? brand);
}

export function accessoryProductJsonLd(item: Accessory, freeShippingMinBRL = 0, reviews?: ProductReviews | null) {
  const brand = accessoryBrand(item);
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: item.name,
    sku: feedID(item.slug),
    gtin: feedGtin(item.gtin),
    description: `${item.name} — acessório para TCG, produto novo, serve para qualquer jogo.`,
    image: item.imageURL ? absoluteURL(item.imageURL) : undefined,
    brand: brand ? { "@type": "Brand", name: brand } : undefined,
    category: "Trading Card Game",
    offers: offerJsonLd(
      `/acessorio/${item.slug}`,
      item.price,
      "https://schema.org/NewCondition",
      freeShippingMinBRL,
      noUnits(item),
      item.shipsFrom,
    ),
    ...productRatingJsonLd(reviews),
  };
}

export function breadcrumbJsonLd(items: { name: string; path?: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      item: it.path ? absoluteURL(it.path) : undefined,
    })),
  };
}

export function itemListJsonLd(name: string, paths: string[], start = 1) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name,
    itemListElement: paths.map((path, i) => ({
      "@type": "ListItem",
      position: start + i,
      url: absoluteURL(path),
    })),
  };
}

// G544: coleção com 1 ou 2 cartas entrava no Merchant como produto sem preço
// ("Encontrado pelo Google"). A página diz com todas as letras que é uma coleção:
// CollectionPage, nunca Product nem Offer no nível de cima.
export function collectionPageJsonLd(name: string, path: string, description: string) {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name,
    description,
    url: absoluteURL(path),
    isPartOf: { "@type": "WebSite", name: "Collecta", url: siteURL },
  };
}

export function articleJsonLd(a: {
  title: string;
  description: string;
  path: string;
  updated: string;
  published?: string;
}) {
  const org = { "@type": "Organization", "@id": ORGANIZATION_ID, name: "Collecta", url: siteURL };
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: a.title,
    description: a.description,
    inLanguage: "pt-BR",
    // Guides record only their last update; with no separate publication date the
    // first known date is the update itself, never an invented earlier one.
    datePublished: a.published ?? a.updated,
    dateModified: a.updated,
    mainEntityOfPage: absoluteURL(a.path),
    image: absoluteURL(SITE_SHARE_IMAGE),
    author: org,
    publisher: { ...org, logo: { "@type": "ImageObject", url: absoluteURL("/mascot.png") } },
  };
}

export interface FaqItem {
  q: string;
  a: string;
  /** Endereço da pergunta na página, para um link levar até ela. Não vai para o Google. */
  id?: string;
}

export function faqJsonLd(items: FaqItem[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((it) => ({
      "@type": "Question",
      name: it.q,
      acceptedAnswer: { "@type": "Answer", text: it.a },
    })),
  };
}
