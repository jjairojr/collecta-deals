import { redirect } from "next/navigation";
import CheckoutView from "@/components/checkout/CheckoutView";
import { loadCatalog } from "@/lib/catalog";
import { boosterDealFor } from "@/lib/free-shipping";
import { EXIT_PARAM, exitApp } from "@/lib/checkout-draft";
import { exitAttribution } from "@/lib/inapp";
import { checkoutWithoutJoin } from "@/lib/join-handoff";

export const metadata = {
  title: "Checkout",
  robots: { index: false },
};

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  // G906: o número do pedido que vai junto não fica no endereço (o GA4 e o Pixel o
  // mandam inteiro). O ?join= de uma aba antiga volta para /checkout sem ele.
  const clean = checkoutWithoutJoin(sp);
  if (clean) {
    redirect(clean);
  }
  // Checkout aberto pelo "⋯ › Abrir no navegador" do Instagram ou do Facebook: o
  // endereço traz o carrinho (checkoutCartPath), que segue por /carrinho/levar.
  // O app de onde a pessoa saiu (lote 159) segue junto; o "#r=<código>" o navegador
  // mantém sozinho nos redirecionamentos.
  const from = exitApp(sp[EXIT_PARAM]);
  const de = from ? `&${EXIT_PARAM}=${from}` : "";
  if (typeof sp.l === "string" && /^[A-Za-z0-9_-]{1,4000}$/.test(sp.l)) {
    // G874 (a): o anúncio (só utm_* e fbclid) segue junto.
    redirect(`/carrinho/levar?l=${sp.l}${de}${exitAttribution(sp)}`);
  }
  // Carrinho que veio pelo link de /carrinho/levar: o checkout o lê do cookie de passagem.
  const fromLink = sp.origem === "link";
  // Só muda três frases: sem o catálogo, o checkout abre com as de sempre.
  // Lote 167 (G532, G533): a regra do frete grátis, a mesma do carrinho; sem catálogo, sem linha.
  const { cardInSite, pixInSite, freeShippingMinBRL, boosterDeal } = await loadCatalog().then(
    (c) => ({
      cardInSite: c.cardInSite,
      pixInSite: c.pixInSite,
      freeShippingMinBRL: c.freeShippingMinBRL,
      boosterDeal: boosterDealFor(c.freeShippingBooster, c.sealed),
    }),
    () => ({ cardInSite: false, pixInSite: false, freeShippingMinBRL: 0, boosterDeal: null }),
  );
  return (
    <CheckoutView
      cardInSite={cardInSite}
      pixInSite={pixInSite}
      freeShippingMinBRL={freeShippingMinBRL}
      boosterDeal={boosterDeal}
      fromLink={fromLink}
      exitFrom={fromLink ? (from ?? undefined) : undefined}
    />
  );
}
