import { createContext, useContext, useState, type ReactNode } from "react";
export const options = [
  { value: "real", label: "Só reais" },
  { value: "test", label: "Só testes" },
  { value: "both", label: "Reais e testes" },
] as const;
type Mode = (typeof options)[number]["value"];

const Context = createContext<{ mode: Mode; change: (mode: Mode) => void } | null>(null);
export const useDataSource = () => useContext(Context);

export function DataSourceProvider({
  accountId,
  demoLink,
  children,
}: {
  accountId: string;
  demoLink: boolean;
  children: ReactNode;
}) {
  const key = "residual:origem-dos-dados:" + accountId;
  const [mode, setMode] = useState<Mode>(() => {
    try {
      const saved = localStorage.getItem(key);
      if (saved === "real" || saved === "test" || saved === "both") return saved;
    } catch {
      /* A seleção também funciona sem armazenamento persistente. */
    }
    return demoLink ? "test" : "real";
  });
  const change = (value: Mode) => {
    setMode(value);
    try {
      localStorage.setItem(key, value);
    } catch {
      /* Preferência apenas nesta sessão. */
    }
  };
  return <Context.Provider value={{ mode, change }}>{children}</Context.Provider>;
}
