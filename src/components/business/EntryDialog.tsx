import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@/components/ui/select";
import {
  BUSINESS_LINES,
  CHANNELS,
  saoPauloDate,
  type ManualRevenue,
  type Acquisition,
} from "@/lib/business/model";
import { saveBusinessRevenue, saveBusinessAcquisition } from "@/lib/business/business.functions";

export function EntryDialog({
  type,
  entry,
  close,
}: {
  type: "revenue" | "acquisition";
  entry: ManualRevenue | Acquisition | null;
  close: () => void;
}) {
  const isRevenue = type === "revenue";
  const [date, setDate] = useState(entry?.date ?? saoPauloDate());
  const [line, setLine] = useState<ManualRevenue["line"]>(
    entry && "line" in entry ? entry.line : "Outros",
  );
  const [channel, setChannel] = useState<Acquisition["channel"]>(
    entry && "channel" in entry ? entry.channel : "Meta Ads",
  );
  const [description, setDescription] = useState(
    entry && "description" in entry ? entry.description : "",
  );
  const [amount, setAmount] = useState(entry ? String(entry.amount).replace(".", ",") : "");
  const [members, setMembers] = useState(
    entry && "new_members" in entry && entry.new_members !== null ? String(entry.new_members) : "",
  );
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [error, setError] = useState("");
  const saveRevenue = useServerFn(saveBusinessRevenue),
    saveAcquisition = useServerFn(saveBusinessAcquisition);
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: async () => {
      const value = Number(
        amount.trim().includes(",") ? amount.replace(/\./g, "").replace(",", ".") : amount,
      );
      if (!amount.trim() || !Number.isFinite(value) || value < 0)
        throw new Error("Informe um valor válido em reais.");
      const common = {
        ...(entry ? { id: entry.id } : {}),
        date,
        amount: value,
        notes: notes || null,
      };
      if (isRevenue) return saveRevenue({ data: { ...common, line, description } });
      const count = members.trim() ? Number(members) : null;
      if (count !== null && (!Number.isInteger(count) || count < 0))
        throw new Error("Informe uma quantidade inteira de membros.");
      return saveAcquisition({ data: { ...common, channel, new_members: count } });
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["business-profit"] });
      toast.success("Lançamento salvo.");
      close();
    },
    onError: (e) => setError(e.message),
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) close();
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {entry ? "Editar" : "Adicionar"} {isRevenue ? "receita" : "captação"}
          </DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            save.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="entry-date">Data</Label>
              <Input
                id="entry-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>{isRevenue ? "Linha" : "Canal"}</Label>
              {isRevenue ? (
                <Select value={line} onValueChange={(v) => setLine(v as ManualRevenue["line"])}>
                  <SelectTrigger aria-label="Linha da receita">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {BUSINESS_LINES.map((l) => (
                      <SelectItem key={l} value={l}>
                        {l}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Select
                  value={channel}
                  onValueChange={(v) => setChannel(v as Acquisition["channel"])}
                >
                  <SelectTrigger aria-label="Canal de captação">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CHANNELS.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          </div>
          {isRevenue && (
            <div className="space-y-1">
              <Label htmlFor="entry-description">Descrição</Label>
              <Input
                id="entry-description"
                maxLength={255}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="entry-amount">Valor (R$)</Label>
              <Input
                id="entry-amount"
                inputMode="decimal"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0,00"
              />
            </div>
            {!isRevenue && (
              <div className="space-y-1">
                <Label htmlFor="entry-members">Novos membros (opcional)</Label>
                <Input
                  id="entry-members"
                  type="number"
                  min="0"
                  step="1"
                  value={members}
                  onChange={(e) => setMembers(e.target.value)}
                />
              </div>
            )}
          </div>
          <div className="space-y-1">
            <Label htmlFor="entry-notes">Observações</Label>
            <Textarea
              id="entry-notes"
              maxLength={1000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={save.isPending} onClick={close}>
              Cancelar
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? "Salvando…" : "Salvar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
