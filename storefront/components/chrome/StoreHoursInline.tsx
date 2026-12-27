import { Fragment } from "react";
import { STORE_HOURS_PARTS } from "@/lib/store";

/**
 * G1043: o horário da loja numa linha de texto, só de STORE_HOURS. Cada parte (um dia e o
 * horário dele) fica inteira na mesma linha; a quebra cai só entre as partes. `capital` põe a
 * primeira letra em maiúscula quando o horário abre a frase (etapa 4 e cartão da retirada).
 */
export default function StoreHoursInline({ capital = false }: { capital?: boolean }) {
  return (
    <>
      {STORE_HOURS_PARTS.map((part, i, all) => (
        <Fragment key={part}>
          {i > 0 && " "}
          <span className="whitespace-nowrap @max-[12em]:whitespace-normal">
            {i === 0 && capital ? part[0].toUpperCase() + part.slice(1) : part}
            {i < all.length - 1 && ";"}
          </span>
        </Fragment>
      ))}
    </>
  );
}
