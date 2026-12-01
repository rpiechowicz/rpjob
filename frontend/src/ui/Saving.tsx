import { useSaving } from "@/account";

/**
 * Says when what the person changed has not reached the server: it waits to be sent again, or the server refused it
 * and the page shows what it has. Not designed yet (see design/PORTING.md): one plain line under the header.
 */
export function SavingNotice() {
  const saving = useSaving();
  if (saving === "ok") return null;
  return (
    <div
      role="status"
      className="w-fade"
      style={{ position: "fixed", top: 76, left: 16, right: 16, width: "fit-content", margin: "0 auto", zIndex: 60, padding: "10px 16px", border: "1px solid #3A372F", borderRadius: 10, background: "#1C1B17", color: "#EFECE5", fontSize: 13.5, lineHeight: 1.4, fontWeight: 600, textAlign: "center", boxShadow: "0 8px 30px rgba(0,0,0,.45)" }}
    >
      {saving === "waiting" ? "Brak połączenia z rpjob. Twoje zmiany zapiszemy, gdy wróci." : "Ostatniej zmiany nie udało się zapisać. Pokazujemy to, co jest zapisane."}
    </div>
  );
}
