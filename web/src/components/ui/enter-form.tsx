import { type ReactNode } from "react";

// EnterForm faz o Enter de qualquer campo valer o toque no botão type="submit". Com o botão
// desligado o navegador não envia nada. Enter segurado conta uma vez só: sem isso ele
// gravaria e, no valor alto, passaria pela conferência sem ninguém ler.
export function EnterForm({
  onSubmit,
  className,
  children,
}: {
  onSubmit: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <form
      noValidate
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.repeat) {
          e.preventDefault();
        }
      }}
    >
      {children}
    </form>
  );
}

// Missing diz, embaixo do botão desligado, o que ainda falta preencher.
export function Missing({ children, className = "" }: { children: string | null; className?: string }) {
  return children ? <p className={`text-xs text-slate-400 ${className}`}>Falta: {children}</p> : null;
}
