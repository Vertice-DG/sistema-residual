// Razões sociais exatas dos dois clientes fictícios cadastrados com as propostas RESD 165/26 e 166/26.
export const seededTestCustomers = ["TESTE · Pátio Alfa", "TESTE · Pátio Beta"];
export type DataMode = "real" | "test" | "both";
export function matchesCustomerMode(name: string | null | undefined, mode: DataMode) {
  return mode === "both" || seededTestCustomers.includes(name ?? "") === (mode === "test");
}

type Filterable<T> = {
  in(column: string, values: string[]): T;
  not(column: string, operator: string, value: string): T;
};
export function filterCustomerMode<T extends Filterable<T>>(
  query: T,
  mode: DataMode,
  column = "client_name",
): T {
  if (mode === "both") return query;
  return mode === "test"
    ? query.in(column, seededTestCustomers)
    : query.not(column, "in", "(" + seededTestCustomers.map((n) => '"' + n + '"').join(",") + ")");
}
