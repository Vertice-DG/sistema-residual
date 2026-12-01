import { useState } from "react";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandInput,
  CommandList,
  CommandGroup,
  CommandItem,
} from "@/components/ui/command";

export const categoryColors = [
  "#16a34a",
  "#2563eb",
  "#7c3aed",
  "#db2777",
  "#dc2626",
  "#ea580c",
  "#ca8a04",
  "#0891b2",
];
export type FinanceCategory = {
  id: string;
  name: string;
  color?: string;
  active: boolean;
  updated_at: string;
};
export function CategoryColorPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Cor da categoria">
      {categoryColors.map((color) => (
        <button
          type="button"
          key={color}
          disabled={disabled}
          aria-label={`Cor ${color}`}
          aria-pressed={color.toLowerCase() === value.toLowerCase()}
          onClick={() => onChange(color)}
          className="grid h-8 w-8 place-items-center rounded-full border-2 border-background shadow-sm outline-offset-2 focus-visible:outline focus-visible:outline-ring"
          style={{ backgroundColor: color }}
        >
          {color.toLowerCase() === value.toLowerCase() && <Check className="h-4 w-4 text-white" />}
        </button>
      ))}
      <label className="flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1 text-xs">
        Outra cor
        <input
          aria-label="Escolher outra cor"
          type="color"
          className="h-6 w-6 cursor-pointer border-0 bg-transparent p-0"
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
    </div>
  );
}
export function FinanceCategoryPicker({
  value,
  color,
  categories,
  onChange,
  disabled,
}: {
  value: string;
  color: string;
  categories: FinanceCategory[];
  onChange: (name: string, color: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false),
    [search, setSearch] = useState(""),
    [newColor, setNewColor] = useState("#16a34a");
  const normalize = (text: string) => text.trim().toLocaleLowerCase("pt-BR");
  const current = categories.find((c) => normalize(c.name) === normalize(value));
  const matching = categories.filter(
    (c) =>
      (c.active || c.id === current?.id || normalize(c.name) === normalize(search)) &&
      normalize(c.name).includes(normalize(search)),
  );
  const exact = categories.some((c) => normalize(c.name) === normalize(search));
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setSearch("");
          setNewColor(color);
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id="finance-category"
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className="w-full justify-between font-normal"
        >
          <span className="flex min-w-0 items-center gap-2">
            {value && (
              <span
                className="h-3 w-3 shrink-0 rounded-full"
                style={{ backgroundColor: current?.color || color }}
              />
            )}
            <span className="truncate">{value || "Selecione ou crie uma categoria"}</span>
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(390px,calc(100vw-2rem))] p-0">
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Buscar ou digitar nova categoria…"
            value={search}
            onValueChange={setSearch}
            maxLength={120}
            onKeyDown={(event) => {
              if (event.key === "Enter" && search.trim() && !exact) {
                event.preventDefault();
                event.stopPropagation();
                onChange(search.trim(), newColor);
                setOpen(false);
              }
            }}
          />
          <CommandList>
            <CommandGroup heading="Categorias">
              {!search.trim() && (
                <CommandItem
                  value="__none"
                  onSelect={() => {
                    onChange("", "#16a34a");
                    setOpen(false);
                  }}
                >
                  Sem categoria
                </CommandItem>
              )}
              {matching.map((c) => (
                <CommandItem
                  key={c.id}
                  value={c.id}
                  disabled={!c.active && c.id !== current?.id}
                  onSelect={() => {
                    onChange(c.name, c.color || "#16a34a");
                    setOpen(false);
                  }}
                >
                  <span
                    className="mr-2 h-3 w-3 rounded-full"
                    style={{ backgroundColor: c.color || "#16a34a" }}
                  />
                  <span className="flex-1">
                    {c.name}
                    {!c.active && " (desativada)"}
                  </span>
                  {c.id === current?.id && <Check className="h-4 w-4" />}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
        {search.trim() && !exact && (
          <div className="space-y-3 border-t p-3">
            <p className="break-words text-sm font-medium">Nova categoria: {search.trim()}</p>
            <CategoryColorPicker value={newColor} onChange={setNewColor} />
            <Button
              type="button"
              className="w-full"
              onClick={() => {
                onChange(search.trim(), newColor);
                setOpen(false);
              }}
            >
              <Plus className="mr-2 h-4 w-4" />
              Usar nova categoria
            </Button>
            <p className="text-xs text-muted-foreground">
              Será cadastrada em Configurações ao salvar a despesa.
            </p>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
