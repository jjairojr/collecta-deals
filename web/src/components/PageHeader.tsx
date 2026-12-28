import type { ReactNode } from "react";
import type { Icon } from "../brand";
import { cn } from "../lib/utils";

export default function PageHeader({
  title,
  description,
  icon: IconCmp,
  badge,
  actions,
  className,
}: {
  title: string;
  description?: string;
  icon?: Icon;
  badge?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-start justify-between gap-4", className)}>
      <div className="flex min-w-0 items-center gap-3">
        {IconCmp && (
          <div className="sticker sticker-sm flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-brand text-white max-[259px]:hidden">
            <IconCmp className="h-5 w-5" />
          </div>
        )}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-3xl font-extrabold text-fg max-[259px]:text-xl max-[259px]:[overflow-wrap:anywhere]">{title}</h1>
            {badge}
          </div>
          {description && <p className="mt-0.5 text-sm text-slate-400">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
