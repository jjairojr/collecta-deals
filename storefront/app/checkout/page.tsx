import { redirect } from "next/navigation";
import CheckoutView from "@/components/checkout/CheckoutView";
import { loadCatalog } from "@/lib/catalog";
import { EXIT_PARAM, exitApp } from "@/lib/checkout-draft";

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
  // O app de onde a pessoa saiu (lote 159) segue junto; o "#r=<código>" o navegador
  // mantém sozinho nos redirecionamentos.
  const from = exitApp(sp[EXIT_PARAM]);
  const de = from ? `&${EXIT_PARAM}=${from}` : "";
  if (typeof sp.l === "string" && /^[A-Za-z0-9_-]{1,4000}$/.test(sp.l)) {
    redirect(`/carrinho/levar?l=${sp.l}${de}`);
  }
  // Carrinho que veio pelo link de /carrinho/levar: o checkout o lê do cookie de passagem.
  const fromLink = sp.origem === "link";
  const raw = sp.join;
  const joinOrder = typeof raw === "string" && /^\d+$/.test(raw) ? raw : undefined;
  // Só muda três frases: sem o catálogo, o checkout abre com as de sempre.
  const { cardInSite, pixInSite } = await loadCatalog().then(
    (c) => ({ cardInSite: c.cardInSite, pixInSite: c.pixInSite }),
    () => ({ cardInSite: false, pixInSite: false }),
  );
  return (
    <CheckoutView
      joinOrder={joinOrder}
      cardInSite={cardInSite}
      pixInSite={pixInSite}
      fromLink={fromLink}
      exitFrom={fromLink ? (from ?? undefined) : undefined}
    />
  );
}
