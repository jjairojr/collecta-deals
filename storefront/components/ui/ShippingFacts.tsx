import Link from "next/link";
import { FREE_OPTION, FREE_SHIPPING_SHORT_TAIL, freeShippingRange } from "@/lib/free-shipping";
import { HANDLING_LABEL } from "@/lib/store";

// Frete e prazo em uma linha, perto do topo das páginas de entrada (/selado/<jogo>,
// /singles/<jogo>, /pokemon-tcg), que é onde chega quem vem de um buscador ou de uma
// IA. O frete grátis só aparece quando o servidor informa o mínimo
// (freeShippingMinBRL > 0), o mesmo que o checkout aplica.
export default function ShippingFacts({
  freeShippingMinBRL,
  className = "",
}: {
  freeShippingMinBRL: number;
  className?: string;
}) {
  const facts = [
    "Frete calculado pelo CEP no checkout",
    ...(freeShippingMinBRL > 0 ? [`Frete grátis ${FREE_OPTION} ${freeShippingRange(freeShippingMinBRL)} ${FREE_SHIPPING_SHORT_TAIL}`] : []),
    `Postagem em até ${HANDLING_LABEL}`,
    "O prazo de entrega depende do CEP e aparece no checkout",
    "Retirada grátis em Goiânia",
  ];
  return (
    <p className={`mt-4 max-w-3xl rounded-[10px] border-2 border-outline bg-surface px-4 py-3 text-[13px] leading-relaxed text-white ${className}`}>
      {facts.join(" · ")}.{" "}
      <Link href="/frete" className="text-brand-soft underline underline-offset-2">
        Frete e prazos
      </Link>
    </p>
  );
}
