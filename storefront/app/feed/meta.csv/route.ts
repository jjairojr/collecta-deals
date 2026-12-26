import { buildFeed, type FeedItem } from "@/lib/feed";

// G1180: feito a cada visita, com o catálogo da mesma cópia de 60 s das páginas
// (loadCatalog). Com revalidate, a Vercel entregava a cópia velha na 1ª visita depois do
// prazo; o Google e a Meta leem poucas vezes por dia, então o preço ficava horas atrasado.
export const dynamic = "force-dynamic";

// Meta's column names overlap Google's but not its vocabulary: availability is
// spelled with a space, and stock goes in quantity_to_sell_on_facebook.
const COLUMNS = [
  "id",
  "title",
  "description",
  "availability",
  "condition",
  "price",
  "link",
  "image_link",
  "brand",
  "quantity_to_sell_on_facebook",
  "google_product_category",
  "product_type",
  "custom_label_0",
  "custom_label_1",
  "custom_label_2",
  "custom_label_3",
];

function cell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function row(it: FeedItem): string {
  return [
    it.id,
    it.title,
    it.description,
    !it.inStock ? "out of stock" : it.shipsFrom ? "preorder" : "in stock",
    it.condition,
    it.price,
    it.link,
    it.imageLink,
    // Meta asks for a brand (or GTIN/MPN) on every row, so an unknown maker still goes out as the store.
    it.brand ?? "Collecta",
    String(it.quantity),
    it.googleCategory,
    it.productType,
    it.labels[0] ?? "",
    it.labels[1] ?? "",
    it.labels[2] ?? "",
    it.labels[3] ?? "",
  ]
    .map(cell)
    .join(",");
}

export async function GET() {
  const items = await buildFeed();
  if (!items) {
    return new Response("catalog unavailable", {
      status: 503,
      headers: { "cache-control": "no-store" },
    });
  }
  const csv = [COLUMNS.map(cell).join(","), ...items.map(row), ""].join("\n");
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      // Sem cópia na CDN: o s-maxage com stale-while-revalidate=86400 guardava o feed por até 1 dia.
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
    },
  });
}
