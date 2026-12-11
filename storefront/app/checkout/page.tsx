import { redirect } from "next/navigation";
import CheckoutView from "@/components/checkout/CheckoutView";
import { loadCatalog } from "@/lib/catalog";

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
  // Checkout aberto pelo "⋯ › Abrir no navegador" do Instagram ou do Facebook: o
  // endereço traz o carrinho (checkoutCartPath), que segue por /carrinho/levar.
  if (typeof sp.l === "string" && /^[A-Za-z0-9_-]{1,4000}$/.test(sp.l)) {
    redirect(`/carrinho/levar?l=${sp.l}`);
  }
  const raw = sp.join;
  const joinOrder = typeof raw === "string" && /^\d+$/.test(raw) ? raw : undefined;
  const { pixInSite } = await loadCatalog();
  return <CheckoutView joinOrder={joinOrder} pixInSite={pixInSite} />;
}
