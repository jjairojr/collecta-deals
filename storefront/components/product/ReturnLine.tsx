import Link from "next/link";
import { RETURN_LINK_LABEL, RETURN_POLICY_PATH, returnLine } from "@/lib/return-line";

// G1319: "leading-[1.5]", e não "leading-5", para as linhas crescerem com a letra a 200%
// (design.md "G1319, adendo 390 e 200%").
// G1348 (design.md "G1348"): o link tem 45 px de toque. A folga vai quase toda para cima,
// porque embaixo começa a do "Só 1 pacote?" (G1344). A margem negativa anula a folga, então
// a linha e o parágrafo não mudam. pt-5 dá 43 px no WebKit, e pt-[21px] dá 44 justos.
export default function ReturnLine({ sealed, className = "" }: { sealed: boolean; className?: string }) {
  return (
    <p className={`text-[13px] leading-[1.5] text-muted ${className}`}>
      {returnLine(sealed)} ·{" "}
      <Link href={RETURN_POLICY_PATH} className="-mt-[22px] -mb-1 inline-block pt-[22px] pb-1 underline underline-offset-2">
        {RETURN_LINK_LABEL}
      </Link>
    </p>
  );
}
