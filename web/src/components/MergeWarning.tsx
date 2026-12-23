import { cn } from "../lib/utils";
import { Button } from "./ui/button";

// G1015: o lote juntou, mas o frete do pedido não foi redividido. O aviso fica na
// tela até a pessoa fechar, porque repetir o juntar não resolve: o frete se refaz
// salvando o pedido em Compras.
export default function MergeWarning({
  children,
  onClose,
  className,
}: {
  children: string;
  onClose: () => void;
  className?: string;
}) {
  if (!children) {
    return null;
  }
  return (
    <div
      role="status"
      className={cn(
        "flex flex-wrap items-center gap-2 rounded-[10px] border-2 border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-300",
        className,
      )}
    >
      <span className="min-w-0 flex-1">{children}</span>
      <Button variant="ghost" size="sm" className="text-amber-300 hover:bg-amber-500/20" onClick={onClose}>
        Fechar
      </Button>
    </div>
  );
}
