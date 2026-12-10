import { type ReactNode } from "react";
import { options, useDataSource } from "@/hooks/use-data-source";
import { Button } from "@/components/ui/button";
import { RevenueReview } from "@/components/receitas/RevenueReview";

export const reviewTabs = new Map([
  ["/contratos", "Contratos"],
  ["/assessoria", "Assessoria"],
  ["/clientes", "Clientes"],
  ["/operacional", "Operacional"],
  ["/propostas", "Proposta"],
  ["/financeiro-propostas", "Receitas"],
  ["/contas-a-pagar", "Despesas"],
]);

export function DataSourceView({ tab, children }: { tab?: string; children: ReactNode }) {
  const source = useDataSource();
  if (!source) return <>{children}</>;
  const { mode, change } = source;
  const shared =
    tab === "Contratos" ||
    tab === "Assessoria" ||
    tab === "Operacional" ||
    tab === "Clientes" ||
    tab === "Receitas" ||
    tab === "Proposta" ||
    tab === "Detalhe da proposta";
  return (
    <>
      <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-2 px-4 pt-4 sm:px-6">
        <span id="data-origin-label" className="text-sm font-medium">
          Exibir dados
        </span>
        <div
          role="group"
          aria-labelledby="data-origin-label"
          className="inline-flex flex-wrap gap-1 rounded-lg border bg-muted/40 p-1"
        >
          {options.map(({ value, label }) => (
            <Button
              key={value}
              size="sm"
              variant={value === mode ? "default" : "ghost"}
              aria-pressed={value === mode}
              onClick={() => change(value)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
      {shared && (tab === "Clientes" ? <div key={mode}>{children}</div> : children)}
      {tab === "Proposta" && mode !== "real" && (
        <details className="mx-auto max-w-6xl p-4">
          <summary className="cursor-pointer">Exemplo local de preços da proposta</summary>
          <RevenueReview initialTab="Proposta" />
        </details>
      )}
      {!shared && mode !== "test" && (
        <section aria-label="Dados reais">
          {mode === "both" && (
            <p className="mx-auto mt-4 max-w-[1500px] px-4 text-sm font-semibold text-primary sm:px-6">
              Dados reais
            </p>
          )}
          {children}
        </section>
      )}
      {!shared && mode !== "real" && (tab || mode === "test") && (
        <section
          aria-label="Dados de teste"
          className={mode === "both" ? "mt-4 border-t border-dashed" : undefined}
        >
          {tab ? (
            <RevenueReview key={tab} initialTab={tab} />
          ) : (
            <p className="p-6 text-muted-foreground">Nenhum dado de teste para esta tela.</p>
          )}
        </section>
      )}
    </>
  );
}
