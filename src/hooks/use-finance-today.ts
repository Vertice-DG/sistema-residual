import { useEffect, useState } from "react";
import { financeToday } from "@/lib/finance-alerts";

// Mantém os vencimentos corretos após a virada do dia e ao voltar para a aba.
export function useFinanceToday() {
  const [today, setToday] = useState(financeToday);
  useEffect(() => {
    const refresh = () => setToday(financeToday());
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return today;
}
