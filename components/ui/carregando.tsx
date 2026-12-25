import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** Esqueleto de lista no lugar de um "Carregando…" solto; o texto segue para o leitor de tela. */
export function Carregando({ texto, className }: { texto: string; className?: string }) {
  return (
    <div role="status" className={cn("flex w-full flex-col gap-2", className)}>
      <span className="sr-only">{texto}</span>
      <Skeleton className="h-14 w-full" />
      <Skeleton className="h-14 w-full" />
      <Skeleton className="h-14 w-2/3" />
    </div>
  );
}
