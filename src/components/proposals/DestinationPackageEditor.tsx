import type { PriceGroup } from "@/lib/proposals";
import { MoneyInput } from "./ProposalFields";

export function DestinationPackageEditor({
  groups,
  onChange,
}: {
  groups: PriceGroup[];
  onChange: (groups: PriceGroup[]) => void;
}) {
  return (
    <>
      <label className="grid gap-1 text-sm">
        Unidade de cobrança
        <select
          aria-label="Unidade de cobrança do pacote"
          className="h-10 w-full rounded-md border bg-background px-3 text-sm"
          value={groups[0].items[0].unit}
          onChange={(e) =>
            onChange(
              groups.map((g) => ({
                ...g,
                items: g.items.map((i) => ({ ...i, unit: e.target.value })),
              })),
            )
          }
        >
          {["a combinar", "caçamba", "viagem", "coleta"].map((u) => (
            <option key={u} value={u}>
              {u === "a combinar" ? "Unidade a combinar" : "Por " + u}
            </option>
          ))}
        </select>
      </label>
      <table className="mt-4 w-full table-fixed text-left text-sm">
        <thead>
          <tr>
            <th>Resíduo</th>
            {groups.map((g) => (
              <th key={g.id} className="px-1">
                {g.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups[0].items.map((row, idx) => (
            <tr key={row.id} className="border-t">
              <th className="py-2 pr-1 font-normal">{row.description}</th>
              {groups.map((g) => (
                <td key={g.id} className="px-1 py-2">
                  <MoneyInput
                    ariaLabel={row.description + " · " + g.title}
                    value={g.items[idx].price}
                    onChange={(price) =>
                      onChange(
                        groups.map((city) =>
                          city.id === g.id
                            ? {
                                ...city,
                                items: city.items.map((i, j) => (j === idx ? { ...i, price } : i)),
                              }
                            : city,
                        ),
                      )
                    }
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
