import type { ReactNode } from "react";

export interface PageHeaderProps {
  title?: ReactNode;
  description?: ReactNode;
  /** Ação principal da tela, à direita do título (abaixo dele no celular). */
  action?: ReactNode;
}

export function PageHeader({ title, description, action }: PageHeaderProps) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
      <div className="min-w-0 flex-1 basis-72">
        {title ? <h1 className="text-2xl font-semibold tracking-tight">{title}</h1> : null}
        {description ? (
          <p className="max-w-3xl text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {action ? <div className="flex flex-wrap items-center gap-2">{action}</div> : null}
    </header>
  );
}
