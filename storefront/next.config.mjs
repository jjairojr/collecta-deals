// Only the real product photos (uploaded to the backend, ~500 KB JPGs) go
// through Vercel's image optimizer, as WebP in five widths. Everything else
// keeps `unoptimized`, so usage stays small: on Hobby the plan includes 5K
// transformations a month and images fail past that; immutable photo URLs and a
// 31-day cache keep each photo to a handful of transformations.
// The backend writes photo URLs with its own public host; accept that one and,
// if different, the host the site reads the catalog from.
const photoHosts = (() => {
  const hosts = new Set(["collecta-deals-production.up.railway.app"]);
  try {
    if (process.env.STOREFRONT_API) {
      hosts.add(new URL(process.env.STOREFRONT_API).hostname);
    }
  } catch {
    // keep the default host
  }
  return [...hosts];
})();

// nosniff: o navegador respeita o tipo do arquivo e não adivinha outro.
// frame-ancestors: nenhum outro site abre a loja dentro dele, para enganar o clique
// do cliente. Não limita o que a loja carrega: pagamento, mapa, Google e Meta seguem.
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  images: {
    formats: ["image/webp"],
    minimumCacheTTL: 2678400,
    deviceSizes: [640, 828, 1080],
    imageSizes: [256, 384],
    remotePatterns: photoHosts.map((hostname) => ({ protocol: "https", hostname, pathname: "/api/item-photos/**" })),
  },
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  async redirects() {
    return [
      { source: "/jogo/:jogo", destination: "/singles/:jogo", permanent: true },
      // G1265: as cartas 30C e 30C-C passaram para as coleções com nome por extenso
      // (G1261). Os endereços com a sigla ficam em links de lotes vendidos e de busca;
      // 308 para a coleção nova, e a query vai junto. Página 2 em diante vai para o começo.
      { source: "/singles/pokemon/colecao/30c", destination: "/singles/pokemon/colecao/celebracao-de-30-anos", permanent: true },
      { source: "/singles/pokemon/colecao/30c/pagina/:n", destination: "/singles/pokemon/colecao/celebracao-de-30-anos", permanent: true },
      { source: "/singles/pokemon/colecao/30c-c", destination: "/singles/pokemon/colecao/celebracao-de-30-anos-cartas-classicas", permanent: true },
      { source: "/singles/pokemon/colecao/30c-c/pagina/:n", destination: "/singles/pokemon/colecao/celebracao-de-30-anos-cartas-classicas", permanent: true },
      // A busca mora em /buscar. Estes endereços já foram usados ou são os que se
      // tenta primeiro; o termo e o resto do endereço (utm, gclid) vão junto.
      { source: "/search", destination: "/buscar", permanent: true },
      { source: "/singles", has: [{ type: "query", key: "q", value: ".+" }], destination: "/buscar", permanent: false },
      // G1174: endereço antigo do Booster 30 Anos JP, que deu 404 no ar (vem de link de
      // anúncio ou post). 301 para a página do produto; o utm, o ?kit= e o resto vão junto.
      { source: "/selado/30th-booster-jp", destination: "/selado/pokemon-30th-booster-jp", statusCode: 301 },
      // G1246: o guia de presente virou "Presente Pokémon até R$ 100", o ano todo, com endereço
      // novo (GIFT_GUIDE_SLUG, lib/gift-pickup.ts). O antigo leva a ele com 308; a query vai junto.
      { source: "/guia/presente-pokemon", destination: "/guia/presente-pokemon-ate-100", permanent: true },
      // G1223: /one-piece dava 404; o hub de One Piece é /one-piece-card-game.
      { source: "/one-piece", destination: "/one-piece-card-game", permanent: true },
    ];
  },
};

export default nextConfig;
