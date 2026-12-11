import { Fragment } from "react";
import { cn } from "../lib/utils";
import type { Look } from "../useWrite";

// O aviso de que a gravação falhou, sempre colado no que a pessoa clicou.
// Com onRelease, o servidor não sabe dizer se entrou: a pessoa confere a lista e libera o botão.
// looks: a lista da tela não mostraria o que foi enviado, e cada um diz onde mais olhar.
export default function WriteError({
  children,
  className,
  onRelease,
  looks = [],
}: {
  children: string | null;
  className?: string;
  onRelease?: () => void;
  looks?: Look[];
}) {
  if (!children) {
    return null;
  }
  return (
    <p role="alert" className={cn("whitespace-normal text-sm text-rose-300", className)}>
      {children}
      {looks.map(({ text, go }) => (
        <Fragment key={text}>
          {" "}
          {go ? (
            <button type="button" onClick={go} className="font-bold underline">
              {text}
            </button>
          ) : (
            text
          )}
        </Fragment>
      ))}
      {onRelease && (
        <>
          {" "}
          <button type="button" onClick={onRelease} className="font-bold underline">
            Conferi a lista e não entrou
          </button>
        </>
      )}
    </p>
  );
}
