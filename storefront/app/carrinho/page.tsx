import { Suspense } from "react";
import CartView from "@/components/cart/CartView";
import CartWaiting from "@/components/cart/CartWaiting";
import Container from "@/components/ui/Container";
import { openSetPaths } from "@/lib/cart-links";
import { loadCatalog } from "@/lib/catalog";
import { boosterDealFor } from "@/lib/free-shipping";
import { gameIndex, suggestPool } from "@/lib/free-shipping-nudge";
import { pickBoosterKit } from "@/lib/offers";

export const metadata = {
  title: "Carrinho",
  robots: { index: false },
};

export const revalidate = 60;

export default async function CarrinhoPage() {
  const { sealed, singles, freeShippingMinBRL, freeShippingBooster } = await loadCatalog();
  return (
    <Suspense
      fallback={
        <Container narrow className="py-16">
          <CartWaiting />
        </Container>
      }
    >
      <CartView
        kitOffer={pickBoosterKit(sealed)}
        freeShippingMinBRL={freeShippingMinBRL}
        boosterDeal={boosterDealFor(freeShippingBooster, sealed)}
        suggestions={suggestPool(singles, freeShippingMinBRL)}
        gameBySku={gameIndex(singles, sealed)}
        openSets={openSetPaths(singles)}
      />
    </Suspense>
  );
}
