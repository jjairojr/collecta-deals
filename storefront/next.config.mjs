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

// Os jogos com página própria (/singles/<jogo> e /selado/<jogo>). É a mesma lista de
// GAME_NAMES em lib/games.ts; tests/busca-enderecos.test.mjs confere as duas.
const GAMES = ["pokemon", "onepiece", "riftbound", "lorcana", "gundam"];
const GAME_QUERY = { type: "query", key: "jogo", value: `(?<jogo>${GAMES.join("|")})` };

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
      // A busca mora em /buscar. Estes endereços já foram usados ou são os que se
      // tenta primeiro; o termo e o resto do endereço (utm, gclid) vão junto.
      { source: "/search", destination: "/buscar", permanent: true },
      { source: "/singles", has: [{ type: "query", key: "q", value: ".+" }], destination: "/buscar", permanent: false },
      // Endereços antigos com o jogo no parâmetro. Ficam aqui, e não na página, para
      // /singles e /selado serem estáticas. O resto do endereço (cond, utm) vai junto.
      { source: "/singles", has: [GAME_QUERY], destination: "/singles/:jogo", permanent: true },
      { source: "/selado", has: [GAME_QUERY], destination: "/selado/:jogo", permanent: true },
    ];
  },
};

export default nextConfig;
