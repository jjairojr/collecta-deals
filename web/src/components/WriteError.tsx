import { cn } from "../lib/utils";

// O aviso de que a gravação falhou, sempre colado no que a pessoa clicou.
export default function WriteError({ children, className }: { children: string | null; className?: string }) {
  if (!children) {
    return null;
  }
  return (
    <p role="alert" className={cn("whitespace-normal text-[11px] text-rose-300", className)}>
      {children}
    </p>
  );
}
