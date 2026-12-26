import Link from "next/link";
import { RETURN_LINK_LABEL, RETURN_POLICY_PATH, returnLine } from "@/lib/return-line";

// G1319: "leading-[1.5]", e não "leading-5", para as linhas crescerem com a letra a 200%
// (design.md "G1319, adendo 390 e 200%"). O link tem 28 px de altura com o py-1 -my-1.
export default function ReturnLine({ sealed, className = "" }: { sealed: boolean; className?: string }) {
  return (
    <p className={`text-[13px] leading-[1.5] text-muted ${className}`}>
      {returnLine(sealed)} ·{" "}
      <Link href={RETURN_POLICY_PATH} className="-my-1 inline-block py-1 underline underline-offset-2">
        {RETURN_LINK_LABEL}
      </Link>
    </p>
  );
}
