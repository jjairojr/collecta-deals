import { buildFeed, type FeedItem } from "@/lib/feed";
import { feedGtin } from "@/lib/gtin";
import { promisedDate } from "@/lib/preorder";
import { siteURL } from "@/lib/site";

// G1180: feito a cada visita, com o catálogo da mesma cópia de 60 s das páginas
// (loadCatalog). Com revalidate, a Vercel entregava a cópia velha na 1ª visita depois do
// prazo; o Google e a Meta leem poucas vezes por dia, então o preço ficava horas atrasado.
export const dynamic = "force-dynamic";

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function tag(name: string, value: string): string {
  return `    <${name}>${esc(value)}</${name}>`;
}

function itemXML(it: FeedItem): string {
  const gtin = feedGtin(it.gtin);
  const lines = [
    "  <item>",
    tag("title", it.title),
    tag("link", it.link),
    tag("description", it.description),
    tag("g:id", it.id),
    tag("g:image_link", it.imageLink),
    tag("g:availability", !it.inStock ? "out_of_stock" : it.shipsFrom ? "preorder" : "in_stock"),
    ...(it.inStock && promisedDate(it.shipsFrom) ? [tag("g:availability_date", `${it.shipsFrom}T00:00-03:00`)] : []),
    tag("g:price", it.price),
    tag("g:condition", it.condition),
    ...(it.freeShipping
      ? [
          "    <g:shipping>",
          `  ${tag("g:country", "BR")}`,
          `  ${tag("g:service", "Frete grátis")}`,
          `  ${tag("g:price", "0.00 BRL")}`,
          "    </g:shipping>",
        ]
      : []),
    ...(it.brand ? [tag("g:brand", it.brand)] : []),
    // Trading cards carry no GTIN or MPN. Without this Merchant Center rejects
    // every item for a missing unique identifier. G1013: a code that fails the
    // GS1 check digit, or starts with 2 (store-internal), goes out the same way.
    gtin ? tag("g:gtin", gtin) : tag("g:identifier_exists", "no"),
    tag("g:google_product_category", it.googleCategory),
    tag("g:product_type", it.productType),
    ...it.labels.map((l, i) => tag(`g:custom_label_${i}`, l)),
    "  </item>",
  ];
  return lines.join("\n");
}

export async function GET() {
  const items = await buildFeed();
  if (!items) {
    return new Response("catalog unavailable", {
      status: 503,
      headers: { "cache-control": "no-store" },
    });
  }
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">',
    "<channel>",
    tag("title", "Collecta — cartas e selados de TCG"),
    tag("link", siteURL),
    tag(
      "description",
      "Catálogo de cartas avulsas, produto selado e acessórios de TCG da Collecta.",
    ),
    ...items.map(itemXML),
    "</channel>",
    "</rss>",
    "",
  ].join("\n");
  return new Response(xml, {
    headers: {
      "content-type": "application/xml; charset=utf-8",
      // Sem cópia na CDN: o s-maxage com stale-while-revalidate=86400 guardava o feed por até 1 dia.
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
    },
  });
}
