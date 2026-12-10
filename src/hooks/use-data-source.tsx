import { createContext, useContext, useState, type ReactNode } from "react";
export const options = [
  { value: "real", label: "Só reais" },
  { value: "test", label: "Só testes" },
  { value: "both", label: "Reais e testes" },
] as const;
type Mode = (typeof options)[number]["value"];

const Context = createContext<{ mode: Mode; change: (mode: Mode) => void } | null>(null);
export const useDataSource = () => useContext(Context);

// A escolha vale apenas enquanto o sistema está aberto. Cada novo acesso começa nos dados reais.
export function DataSourceProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<Mode>("real");
  return <Context.Provider value={{ mode, change: setMode }}>{children}</Context.Provider>;
}
