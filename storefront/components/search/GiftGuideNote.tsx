import Link from "next/link";
import { guideBySlug, guidePath } from "@/lib/guides";

/** G937: uma linha com o guia de presentes, logo abaixo de "{Nome} para presente". */
export default function GiftGuideNote() {
  const guide = guideBySlug("presente-pokemon");
  if (!guide) {
    return null;
  }
  return (
    <p className="mt-2 text-sm text-muted">
      Para outras ideias, veja o{" "}
      {/* O ponto fica junto do link: sem isto, a 320 ele cai sozinho na linha de baixo. */}
      <span className="whitespace-nowrap">
        <Link href={guidePath(guide)} className="inline-block py-2 text-brand-soft underline underline-offset-2">
          guia de presentes
        </Link>
        .
      </span>
    </p>
  );
}
