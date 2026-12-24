import { redirect } from "next/navigation";
import { setHandoffCookie } from "@/lib/handoff";
import { EXIT_PARAM, exitApp } from "@/lib/checkout-draft";
import { decodeCart, exitAttribution } from "@/lib/inapp";

// Leva o carrinho de um navegador para outro (do Instagram para o Safari ou o
// Chrome): o link traz só SKU e quantidade, e preço e estoque saem do catálogo,
// como na passagem do app. Abre direto no checkout (G498): quem saiu do app para
// pagar no cartão não passa de novo pelo carrinho.
export async function GET(req: Request): Promise<Response> {
  const params = new URL(req.url).searchParams;
  const lines = decodeCart(params.get("l") ?? "");
  if (lines.length === 0) {
    redirect("/carrinho");
  }
  await setHandoffCookie(lines);
  // Lote 159: o app de onde a pessoa saiu segue para medir a chegada. O "#r=<código>"
  // não passa por aqui: o navegador o leva sozinho para o endereço novo.
  const from = exitApp(params.get(EXIT_PARAM));
  // G874 (a): o anúncio (só utm_* e fbclid) segue até o checkout, a 1ª página que o GA vê.
  const ad = exitAttribution(params);
  redirect(from ? `/checkout?origem=link&${EXIT_PARAM}=${from}${ad}` : `/checkout?origem=link${ad}`);
}
