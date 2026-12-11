import { cn } from "../lib/utils";

// O aviso de que a gravação falhou, sempre colado no que a pessoa clicou.
// Com onRelease, o servidor não sabe dizer se entrou: a pessoa confere a lista e libera o botão.
export default function WriteError({
  children,
  className,
  onRelease,
}: {
  children: string | null;
  className?: string;
  onRelease?: () => void;
}) {
  if (!children) {
    return null;
  }
  return (
    <p role="alert" className={cn("whitespace-normal text-[11px] text-rose-300", className)}>
      {children}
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
