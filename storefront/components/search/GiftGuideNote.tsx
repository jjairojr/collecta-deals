import Link from "next/link";
import { SEARCH_BUTTON } from "@/components/search/SearchTitle";
import { guideBySlug, guidePath } from "@/lib/guides";

/** G937: o guia de presentes junto dos produtos achados ("presente pikachu"). */
export default function GiftGuideNote() {
  const guide = guideBySlug("presente-pokemon");
  if (!guide) {
    return null;
  }
  return (
    <div className="mt-4">
      <p className="max-w-[680px] text-base leading-relaxed text-white">
        Procurando um presente? O guia mostra o que comprar por pessoa e por faixa de preço.
      </p>
      <Link href={guidePath(guide)} className={`${SEARCH_BUTTON} mt-3 bg-brand text-outline`}>
        VER O GUIA DE PRESENTES
      </Link>
    </div>
  );
}
