import { FinanceRegistry } from "./centros-de-custo";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { createFileRoute } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Plus, Pencil } from "lucide-react";
import { toast } from "sonner";
import { useFinanceCategories, type CostCenter } from "@/hooks/use-cost-centers";
import { CategoryColorPicker } from "@/components/FinanceCategoryPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
export const Route = createFileRoute("/_app/configuracoes-financeiro")({
  component: FinanceSettings,
});
function FinanceSettings() {
  const categories = useFinanceCategories();
  const [search, setSearch] = useState(""),
    [inactive, setInactive] = useState(false);
  const [draft, setDraft] = useState<{ name: string; color: string; old?: CostCenter } | null>(
    null,
  );
  const rows = (categories.data || []).filter(
    (c) =>
      (inactive || c.active) &&
      c.name.toLocaleLowerCase("pt-BR").includes(search.toLocaleLowerCase("pt-BR")),
  );
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    try {
      await categories.save.mutateAsync({
        old: draft.old,
        values: { name: draft.name.trim(), color: draft.color },
      });
      setDraft(null);
      toast.success("Categoria salva.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar a categoria.");
    }
  }
  return (
    <main className="mx-auto max-w-5xl space-y-6 p-4 md:p-8">
      <header>
        <h1 className="text-2xl font-bold">Configurações do Financeiro</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Cadastre categorias e cores, bancos e contas para organizar as despesas.
        </p>
      </header>
      <Tabs defaultValue="categorias">
        <TabsList aria-label="Configurações do Financeiro">
          <TabsTrigger value="categorias">Categorias</TabsTrigger>
          <TabsTrigger value="bancos">Bancos e contas</TabsTrigger>
        </TabsList>
        <TabsContent value="categorias">
          <section className="space-y-4 pt-3" aria-label="Categorias">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="mr-auto text-lg font-semibold">Categorias</h2>
              <Button onClick={() => setDraft({ name: "", color: "#16a34a" })}>
                <Plus className="mr-2 h-4 w-4" />
                Nova categoria
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Input
                className="max-w-sm"
                aria-label="Buscar categorias"
                placeholder="Buscar categoria…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={inactive}
                  onChange={(e) => setInactive(e.target.checked)}
                />
                Mostrar desativadas
              </label>
            </div>
            {categories.error && (
              <p role="alert" className="text-sm text-destructive">
                {categories.error.message}
              </p>
            )}
            <div className="divide-y overflow-hidden rounded-xl border bg-card">
              {rows.map((c) => (
                <div key={c.id} className="flex flex-wrap items-center gap-3 p-4">
                  <span
                    className="h-4 w-4 shrink-0 rounded-full"
                    style={{ backgroundColor: c.color || "#16a34a" }}
                  />
                  <span className="min-w-0 flex-1 break-words font-medium">
                    {c.name}
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      {c.active ? "" : "Desativada"}
                    </span>
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={categories.save.isPending}
                    onClick={() => setDraft({ old: c, name: c.name, color: c.color || "#16a34a" })}
                  >
                    <Pencil className="mr-2 h-3 w-3" />
                    Editar cor
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={categories.save.isPending}
                    onClick={async () => {
                      try {
                        await categories.save.mutateAsync({
                          old: c,
                          values: { active: !c.active },
                        });
                        toast.success(
                          c.active
                            ? "Categoria desativada. Histórico preservado."
                            : "Categoria reativada.",
                        );
                      } catch (error) {
                        toast.error(
                          error instanceof Error ? error.message : "Não foi possível atualizar.",
                        );
                      }
                    }}
                  >
                    {c.active ? "Desativar" : "Reativar"}
                  </Button>
                </div>
              ))}
              {!rows.length && (
                <p className="p-8 text-center text-sm text-muted-foreground">
                  {categories.isLoading
                    ? "Carregando categorias…"
                    : "Nenhuma categoria encontrada. Você também pode criar uma ao lançar uma despesa."}
                </p>
              )}
            </div>
          </section>
        </TabsContent>
        <TabsContent value="bancos">
          <FinanceRegistry bank embedded />
        </TabsContent>
      </Tabs>
      <Dialog
        open={!!draft}
        onOpenChange={(open) => {
          if (!open && !categories.save.isPending) setDraft(null);
        }}
      >
        <DialogContent>
          <DialogTitle>{draft?.old ? "Editar cor da categoria" : "Nova categoria"}</DialogTitle>
          <DialogDescription>
            {draft?.old
              ? "A nova cor também aparecerá nas despesas desta categoria."
              : "Escolha um nome e uma cor. A categoria ficará disponível nos lançamentos."}
          </DialogDescription>
          {draft && (
            <form onSubmit={save} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="category-name">Nome</Label>
                <Input
                  id="category-name"
                  required
                  maxLength={120}
                  disabled={!!draft.old || categories.save.isPending}
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Cor</Label>
                <CategoryColorPicker
                  value={draft.color}
                  disabled={categories.save.isPending}
                  onChange={(color) => setDraft({ ...draft, color })}
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={categories.save.isPending}
                  onClick={() => setDraft(null)}
                >
                  Cancelar
                </Button>
                <Button disabled={categories.save.isPending || !draft.name.trim()}>
                  {categories.save.isPending ? "Salvando…" : "Salvar categoria"}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </main>
  );
}
