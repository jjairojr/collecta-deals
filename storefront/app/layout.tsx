import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { GoogleAnalytics } from "@next/third-parties/google";
import "./globals.css";
import { AccountProvider } from "@/lib/account";
import { CartProvider } from "@/lib/cart";
import { gradedGames, loadCatalog } from "@/lib/catalog";
import { barBootScript, barConflicts } from "@/lib/deadline-bar";
import { loadVitrine, popupProduct } from "@/lib/vitrine";
import { organizationJsonLd, storeJsonLd, webSiteJsonLd } from "@/lib/seo";
import { siteURL } from "@/lib/site";
import { measureBootScript, measuredHosts } from "@/lib/measure";
import AnnouncementBar from "@/components/chrome/AnnouncementBar";
import DeadlineBar from "@/components/promo/DeadlineBar";
import PromoImage from "@/components/promo/PromoImage";
import ExitPopup from "@/components/promo/ExitPopup";
import Header from "@/components/chrome/Header";
import TabBar from "@/components/chrome/TabBar";
import Footer from "@/components/chrome/Footer";
import Scanlines from "@/components/chrome/Scanlines";
import CartToast from "@/components/cart/CartToast";
import { pickCardAccessory } from "@/lib/offers";
import GAFlush from "@/components/chrome/GAFlush";
import MetaPixel from "@/components/chrome/MetaPixel";
import JsonLd from "@/components/seo/JsonLd";

// The font files live in the repository (app/fonts, Google Fonts latin subset, OFL).
// Downloading them in the build fails now and then: Google sometimes answers with an
// address without the file extension, which next/font/google cannot read.
// Baloo 2 and DM Sans are variable files: one file serves the listed weights.
const baloo = localFont({
  src: [
    { path: "./fonts/baloo-2-latin.woff2", weight: "600" },
    { path: "./fonts/baloo-2-latin.woff2", weight: "700" },
    { path: "./fonts/baloo-2-latin.woff2", weight: "800" },
  ],
  variable: "--font-baloo",
});
const dmSans = localFont({
  src: [
    { path: "./fonts/dm-sans-latin.woff2", weight: "400" },
    { path: "./fonts/dm-sans-latin.woff2", weight: "500" },
    { path: "./fonts/dm-sans-latin.woff2", weight: "700" },
  ],
  variable: "--font-dm-sans",
});
const pressStart = localFont({
  src: "./fonts/press-start-2p-latin.woff2",
  weight: "400",
  variable: "--font-press-start",
});

export const metadata: Metadata = {
  metadataBase: new URL(siteURL),
  title: {
    default: "Collecta TCG — Loja de cartinhas Pokémon e card games em Goiânia",
    template: "%s — Collecta",
  },
  description:
    "Loja de card games (TCG) com cartinhas Pokémon, One Piece e Riftbound: booster box, ETB, blister e cartas avulsas originais, conferidos um a um. Pix ou cartão, envio para todo o Brasil e loja física em Goiânia.",
  applicationName: "Collecta",
  // Merchant Center verifies by reading the served HTML, so the tag has to be
  // rendered server-side — the GA snippet only appears after hydration and is
  // invisible to the verifier.
  // Bing Webmaster: colar o código da tag msvalidate.01 em BING_SITE_VERIFICATION
  // (variável da Vercel). Sem ela, nenhuma tag do Bing sai no HTML.
  verification: {
    google: "XoLIZnAr8k3IRTvhhH2xi3uSc1Rr3Z4GYa4VTPg5_2w",
    ...(process.env.BING_SITE_VERIFICATION
      ? { other: { "msvalidate.01": process.env.BING_SITE_VERIFICATION } }
      : {}),
  },
  openGraph: {
    type: "website",
    locale: "pt_BR",
    siteName: "Collecta",
  },
  twitter: {
    card: "summary_large_image",
  },
};

export const viewport: Viewport = {
  themeColor: "#141416",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [catalog, vitrine] = await Promise.all([loadCatalog(), loadVitrine()]);
  const { navGames, accessories } = catalog;
  const graded = gradedGames(catalog);
  const games = navGames.map((g) => ({ id: g.id, name: g.name, graded: graded.has(g.id) }));
  const showAccessories = accessories.length > 0;
  const conflicts = barConflicts(catalog.sealed, { imageAlt: vitrine.barImage?.alt, phrases: vitrine.phrases });
  return (
    <html
      lang="pt-BR"
      suppressHydrationWarning
      className={`${baloo.variable} ${dmSans.variable} ${pressStart.variable}`}
    >
      <body>
        <script
          dangerouslySetInnerHTML={{ __html: measureBootScript(measuredHosts(), process.env.NEXT_PUBLIC_GA_ID) }}
        />
        <JsonLd data={organizationJsonLd()} />
        <JsonLd data={webSiteJsonLd()} />
        <JsonLd data={storeJsonLd()} />
        <AccountProvider>
        <CartProvider>
          <Scanlines />
          {conflicts.length > 0 && <script dangerouslySetInnerHTML={{ __html: barBootScript(conflicts) }} />}
          <DeadlineBar conflicts={conflicts}>
            {vitrine.barImage ? (
              <div className="overflow-hidden border-b-4 border-outline bg-royal">
                <PromoImage
                  image={vitrine.barImage}
                  href={vitrine.barImage.href}
                  slot="faixa_topo"
                  priority
                  imgClassName="h-auto sm:h-[60px] sm:object-cover sm:object-center"
                />
              </div>
            ) : (
              <AnnouncementBar extra={vitrine.phrases} freeShippingMinBRL={catalog.freeShippingMinBRL} />
            )}
          </DeadlineBar>
          <Header />
          <TabBar games={games} showAccessories={showAccessories} />
          <main className="min-h-[60vh]">{children}</main>
          <Footer />
          <CartToast accessory={pickCardAccessory(accessories)} />
          <ExitPopup product={popupProduct(catalog, vitrine.popup)} />
        </CartProvider>
        </AccountProvider>
        <MetaPixel />
        {process.env.NEXT_PUBLIC_GA_ID && (
          <>
            <GoogleAnalytics gaId={process.env.NEXT_PUBLIC_GA_ID} />
            <GAFlush />
          </>
        )}
      </body>
    </html>
  );
}
