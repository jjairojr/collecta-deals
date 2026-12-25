import { loadCatalog } from "@/lib/catalog";
import { llmsLines } from "@/lib/llms";

// G1175: feita a cada visita, com o catálogo da mesma cópia de 60 s das páginas
// (loadCatalog). Com revalidate, a Vercel entregava a cópia velha na 1ª visita depois do
// prazo; como os robôs vêm pouco, o preço e o frete grátis ficavam horas atrasados.
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const lines = llmsLines(await loadCatalog());
  lines.push("", `Atualizado em ${new Date().toISOString().slice(0, 10)}.`, "");
  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
}
