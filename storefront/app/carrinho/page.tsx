import { Suspense } from "react";
import CartView from "@/components/cart/CartView";
import CartWaiting from "@/components/cart/CartWaiting";
import Container from "@/components/ui/Container";
import { loadCatalog } from "@/lib/catalog";
import { boosterDealFor } from "@/lib/free-shipping";
import { pickBoosterKit } from "@/lib/offers";

export const metadata = {
  title: "Carrinho",
  robots: { index: false },
};

export const revalidate = 60;

export default async function CarrinhoPage() {
  const { sealed, freeShippingMinBRL, freeShippingBooster } = await loadCatalog();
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
      />
    </Suspense>
  );
}
