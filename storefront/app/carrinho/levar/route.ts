import { redirect } from "next/navigation";
import { resolveCartLines } from "@/lib/catalog";
import { setHandoffCookie } from "@/lib/handoff";
import { decodeCart } from "@/lib/inapp";

// Leva o carrinho de um navegador para outro (do Instagram para o Safari ou o
// Chrome): o link traz só SKU e quantidade, e preço e estoque saem do catálogo,
// como na passagem do app. Abre direto no checkout (G498): quem saiu do app para
// pagar no cartão não passa de novo pelo carrinho.
export async function GET(req: Request): Promise<Response> {
  const lines = decodeCart(new URL(req.url).searchParams.get("l") ?? "");
  if (lines.length === 0) {
    redirect("/carrinho");
  }
  await setHandoffCookie(await resolveCartLines(lines));
  redirect("/checkout?origem=link");
}
