import { useCallback, useEffect, useState, type ReactNode } from "react";
import { unlockPage } from "@/lib/celetus/admin-overview.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type PinScope = "visao-geral" | "tannus";

// The page PIN is checked on the server; the browser only keeps a short-lived
// token in sessionStorage (and in memory). The page locks again when that
// token expires, is removed or changed in storage, or the server rejects it.
type Stored = { token: string; expiresAt: number };
const storageKey = (scope: PinScope) => `pin_session_${scope}`;

function readStored(scope: PinScope): Stored | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(storageKey(scope));
    if (!raw) return null;
    const v = JSON.parse(raw) as Stored;
    return typeof v?.token === "string" && typeof v?.expiresAt === "number" ? v : null;
  } catch {
    return null;
  }
}

export function isPinRequiredError(err: unknown) {
  return err instanceof Error && err.message.includes("PIN_REQUIRED");
}

export function usePinSession(scope: PinScope) {
  const [session, setSession] = useState<Stored | null>(() => {
    const s = readStored(scope);
    return s && s.expiresAt > Date.now() ? s : null;
  });

  const lock = useCallback(() => {
    if (typeof window !== "undefined") sessionStorage.removeItem(storageKey(scope));
    setSession(null);
  }, [scope]);

  const unlock = useCallback(
    (s: Stored) => {
      sessionStorage.setItem(storageKey(scope), JSON.stringify(s));
      setSession(s);
    },
    [scope],
  );

  // Re-check often and whenever the tab comes back: any change in storage locks.
  useEffect(() => {
    if (!session) return;
    const check = () => {
      const s = readStored(scope);
      if (!s || s.token !== session.token || s.expiresAt <= Date.now()) lock();
    };
    const id = setInterval(check, 2000);
    window.addEventListener("focus", check);
    window.addEventListener("storage", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", check);
      window.removeEventListener("storage", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [scope, session, lock]);

  return { token: session?.token ?? null, unlock, lock };
}

const fmtWait = (ms: number) => {
  const min = Math.ceil(ms / 60000);
  return min <= 1 ? "1 minuto" : `${min} minutos`;
};

export function PinGate({
  scope,
  description,
  onUnlock,
}: {
  scope: PinScope;
  description: string;
  onUnlock: (s: Stored) => void;
}) {
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!pw || busy) return;
          setBusy(true);
          setMsg(null);
          try {
            const r = await unlockPage({ data: { scope, pin: pw } });
            if (r.ok) {
              setPw("");
              onUnlock({ token: r.token, expiresAt: r.expiresAt });
              return;
            }
            setMsg(
              r.reason === "locked"
                ? `Muitas tentativas. Tente de novo em ${fmtWait(r.retryInMs ?? 0)}.`
                : r.reason === "not_configured"
                  ? "Senha ainda não configurada no servidor."
                  : "Senha incorreta.",
            );
          } catch {
            setMsg("Não deu para conferir a senha agora. Tente de novo.");
          } finally {
            setBusy(false);
          }
        }}
        className="w-full max-w-sm space-y-4 rounded-lg border bg-card p-6 shadow-sm"
      >
        <div className="space-y-1">
          <h1 className="text-lg font-semibold">Acesso restrito</h1>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        <Input
          type="password"
          autoComplete="off"
          autoFocus
          value={pw}
          onChange={(e) => {
            setPw(e.target.value);
            if (msg) setMsg(null);
          }}
          placeholder="Senha"
        />
        {msg && <p className="text-sm text-destructive">{msg}</p>}
        <Button type="submit" className="w-full" disabled={busy || !pw}>
          {busy ? "Conferindo…" : "Entrar"}
        </Button>
      </form>
    </div>
  );
}

/** Renders children only with a valid session; otherwise the PIN form. */
export function PinProtected({
  scope,
  description,
  children,
}: {
  scope: PinScope;
  description: string;
  children: (token: string, lock: () => void) => ReactNode;
}) {
  const { token, unlock, lock } = usePinSession(scope);
  if (!token) return <PinGate scope={scope} description={description} onUnlock={unlock} />;
  return <>{children(token, lock)}</>;
}
