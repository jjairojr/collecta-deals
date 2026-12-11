import { type ReactNode } from "react";
import { cn } from "../lib/utils";

// A caixa verde de que a gravação entrou, com o que dá para fazer em seguida em action.
export default function DoneNotice({
  children,
  detail,
  action,
  className,
}: {
  children: ReactNode;
  detail?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[14px] border-2 border-emerald-900/50 bg-emerald-950/30 px-4 py-3 text-sm text-emerald-200",
        className,
      )}
    >
      <div className="min-w-0">
        <div className="font-semibold">{children}</div>
        {detail && <div className="text-[11px] text-emerald-300/80">{detail}</div>}
      </div>
      {action}
    </div>
  );
}
