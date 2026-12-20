import Link from "next/link";
import { searchPath } from "@/lib/search-path";

// A busca trocou uma palavra escrita errada: diz qual termo achou e deixa buscar o
// digitado. Vale para o resultado à venda e para o esgotado (G824).
export default function CorrectedNote({ term, corrected }: { term: string; corrected: string }) {
  return (
    <p className="mt-2 text-sm text-muted">
      Mostrando resultado para “{corrected}”.{" "}
      <Link href={searchPath(term, { exato: "1" })} className="inline-block py-2 text-brand-soft underline underline-offset-2">
        Buscar “{term}” mesmo assim
      </Link>
    </p>
  );
}
