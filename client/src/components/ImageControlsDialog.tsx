import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { apiRequest } from "@/lib/queryClient";
import { Loader2, ImageIcon, RefreshCw, ShieldCheck } from "lucide-react";

interface Svc {
  id: string; label: string; kind: string; provider: string;
  providerUsd: number; credits: number; enabled: boolean; proOnly?: boolean; help: string;
}
interface Controls {
  master: number;
  caps: { free: number; pro: number; premium: number };
  services: Svc[];
  falKey: boolean;
  trials?: { feature: string; freeLimit: number; windowDays: number; enabled: boolean }[];
  month: string;
}
interface Billing {
  summary: { pending: number; settled: number; refunded: number; estimatedProviderSpendUsd: number };
  recent: { request_id: string; service_id: string; model_id: string; requested_count: number; successful_count: number; charged_credits: number; provider_usd_estimate: number; status: string; created_at: string }[];
}
const KINDS: Record<string, string> = { generate: "Make pictures", upscale: "Upscale", edit: "Edit", control: "Control", "3d": "3D" };

/** Admin-only image model, provider-cost and billing controls. */
export default function ImageControlsDialog() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<Record<string, string>>({});
  const [refundBusy, setRefundBusy] = useState<string | null>(null);
  const { data, isFetching, refetch } = useQuery<Controls>({
    queryKey: ["/api/admin/image-controls"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/image-controls")).json(),
    enabled: open,
  });
  const { data: billing, isLoading: billingLoading, refetch: refetchBilling } = useQuery<Billing>({
    queryKey: ["/api/admin/image-billing"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/image-billing")).json(),
    enabled: open,
    refetchInterval: open ? 15000 : false,
  });
  const put = async (key: string, value: number) => {
    setMsg((m) => ({ ...m, [key]: "Saving..." }));
    try {
      const r = await apiRequest("PUT", `/api/admin/feature-costs/${key}`, { cost: Math.round(value) });
      const b = await r.json().catch(() => ({}));
      if (!r.ok || b?.success === false) throw new Error(b?.message || `HTTP ${r.status}`);
      setMsg((m) => ({ ...m, [key]: "Saved" }));
      qc.invalidateQueries({ queryKey: ["/api/admin/image-controls"] });
    } catch (e: any) { setMsg((m) => ({ ...m, [key]: `Error: ${String(e?.message).slice(0, 90)}` })); }
  };
  const val = (key: string, fallback: number) => draft[key] ?? String(fallback);
  const refresh = () => { refetch(); refetchBilling(); };
  const refundPending = async (requestId: string) => {
    if (!window.confirm("Refund this stale pending image reservation? This is only for requests older than 15 minutes.")) return;
    setRefundBusy(requestId);
    try {
      const response = await apiRequest("POST", `/api/admin/image-billing/${encodeURIComponent(requestId)}/refund`);
      const body = await response.json().catch(() => ({}));
      if (!response.ok || body?.success !== true) throw new Error(body?.message || `HTTP ${response.status}`);
      await refetchBilling();
    } catch (error: any) {
      setMsg((current) => ({ ...current, billing: String(error?.message || "Refund failed") }));
    } finally {
      setRefundBusy(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" data-testid="button-image-controls"><ImageIcon className="w-4 h-4 mr-2" />Image controls</Button>
      </DialogTrigger>
      <DialogContent className="max-w-3xl max-h-[88vh] overflow-y-auto" data-testid="dialog-image-controls">
        <DialogHeader>
          <DialogTitle>Image controls — Admin</DialogTitle>
          <DialogDescription>Private operations panel. Provider cost estimates, billing policy and model switches are visible to administrators only.</DialogDescription>
        </DialogHeader>
        {!data ? <div className="py-8 flex justify-center"><Loader2 className="w-5 h-5 animate-spin" /></div> : (
          <div className="space-y-5">
            <div className="rounded-lg border p-3 flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-[220px] text-sm">
                <p className="font-medium">fal.ai server connection</p>
                <p className={data.falKey ? "text-green-600" : "text-destructive"}>{data.falKey ? "Server key is configured" : "FAL_KEY is missing from Render Environment"}</p>
                <p className="text-xs text-muted-foreground mt-1">The key stays on the backend and is never sent to student devices.</p>
              </div>
              <Button size="sm" variant="outline" onClick={refresh} disabled={isFetching || billingLoading}><RefreshCw className="w-4 h-4 mr-2" />Re-check</Button>
            </div>

            <div className="rounded-lg border p-3 space-y-3">
              <div className="flex items-center gap-2"><ShieldCheck className="w-4 h-4" /><p className="font-medium text-sm">Image billing safeguards</p></div>
              <div className="grid gap-2 sm:grid-cols-3 text-sm">
                <div><p className="font-medium">Credit reservation</p><p className="text-xs text-muted-foreground">Reserved atomically before a paid provider request.</p></div>
                <div><p className="font-medium">Successful outputs only</p><p className="text-xs text-muted-foreground">Failed or unsaved outputs are refunded during settlement.</p></div>
                <div><p className="font-medium">Automatic paid retries</p><p className="text-xs text-muted-foreground">Off. One selected model is used per request.</p></div>
              </div>
              <p className="text-xs text-muted-foreground">Provider costs below are internal 1K-output estimates for administrators. Students do not see provider costs, margins, reservation details or retry policy.</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="rounded-md bg-muted/40 p-2"><p className="text-xs text-muted-foreground">Pending</p><p className="font-semibold tabular-nums">{billing?.summary.pending ?? "—"}</p></div>
                <div className="rounded-md bg-muted/40 p-2"><p className="text-xs text-muted-foreground">Settled</p><p className="font-semibold tabular-nums">{billing?.summary.settled ?? "—"}</p></div>
                <div className="rounded-md bg-muted/40 p-2"><p className="text-xs text-muted-foreground">Refunded</p><p className="font-semibold tabular-nums">{billing?.summary.refunded ?? "—"}</p></div>
                <div className="rounded-md bg-muted/40 p-2"><p className="text-xs text-muted-foreground">Provider estimate (recent)</p><p className="font-semibold tabular-nums">${(billing?.summary.estimatedProviderSpendUsd ?? 0).toFixed(3)}</p></div>
              </div>
              {msg.billing ? <p className="text-xs text-destructive">{msg.billing}</p> : null}
              {billing?.recent?.length ? (
                <div className="space-y-1">
                  <p className="text-xs font-medium">Recent image requests</p>
                  {billing.recent.slice(0, 8).map((item) => (
                    <div key={item.request_id} className="flex flex-wrap justify-between gap-2 border-t py-2 text-xs">
                      <span className="min-w-0 break-all">{item.service_id} · {item.successful_count}/{item.requested_count} outputs · {item.status}</span>
                      <span className="tabular-nums">${Number(item.provider_usd_estimate || 0).toFixed(3)} provider estimate</span>
                      {item.status === "reserved" && Date.now() - new Date(item.created_at).getTime() >= 15 * 60 * 1000 ? (
                        <Button size="sm" variant="outline" disabled={refundBusy === item.request_id} onClick={() => refundPending(item.request_id)}>
                          {refundBusy === item.request_id ? <Loader2 className="w-3 h-3 animate-spin" /> : "Refund stale reservation"}
                        </Button>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : <p className="text-xs text-muted-foreground">{billingLoading ? "Loading billing records..." : "No image billing records yet."}</p>}
            </div>

            <div className="rounded-lg border p-3 flex items-center justify-between">
              <div><p className="text-sm font-medium">All image features</p><p className="text-xs text-muted-foreground">Master switch. Off stops every image operation.</p></div>
              <Switch checked={data.master > 0} onCheckedChange={(v) => put("img_master", v ? 1 : 0)} data-testid="switch-image-master" />
            </div>
            <div>
              <p className="text-sm font-medium mb-2">Monthly image limit per plan</p>
              <div className="grid grid-cols-3 gap-3">
                {(["free", "pro", "premium"] as const).map((p) => {
                  const key = `image_cap_${p}`;
                  return <div key={p} className="space-y-1">
                    <label className="text-xs text-muted-foreground capitalize">{p}</label>
                    <div className="flex gap-1"><Input type="number" min={0} value={val(key, data.caps[p])} onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))} /><Button size="sm" onClick={() => put(key, Number(val(key, data.caps[p])))}>Save</Button></div>
                    <p className="text-[11px] text-muted-foreground">{msg[key]}</p>
                  </div>;
                })}
              </div>
            </div>
            {data.trials?.length ? <div className="rounded-lg border p-3">
              <p className="text-sm font-medium mb-2">Free trial policy</p>
              {data.trials.filter((t) => t.feature.startsWith("image_")).map((t) => (
                <p key={t.feature} className="text-xs text-muted-foreground">{t.feature}: {t.enabled ? t.freeLimit + " use(s) per " + t.windowDays + " days" : "disabled"}</p>
              ))}
            </div> : null}
            {Object.keys(KINDS).map((kind) => {
              const rows = data.services.filter((s) => s.kind === kind);
              if (!rows.length) return null;
              return <div key={kind}>
                <p className="text-sm font-medium mb-2">{KINDS[kind]}</p>
                <div className="space-y-2">
                  {rows.map((svc) => {
                    const ck = `img_${svc.id}`, ok = `img_on_${svc.id}`;
                    return <div key={svc.id} className="rounded-lg border p-3 grid gap-2 sm:grid-cols-[1fr_auto_auto] items-center">
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{svc.label}{svc.proOnly ? " (Pro only)" : ""}</p>
                        <p className="text-xs text-muted-foreground">{svc.help}. Provider estimate: ${svc.providerUsd.toFixed(3)} per standard output.</p>
                        <p className="text-[11px] text-muted-foreground">{msg[ck] || msg[ok]}</p>
                      </div>
                      <div className="flex gap-1"><Input className="w-20" type="number" min={0} value={val(ck, svc.credits)} onChange={(e) => setDraft((d) => ({ ...d, [ck]: e.target.value }))} /><Button size="sm" onClick={() => put(ck, Number(val(ck, svc.credits)))}>Save</Button></div>
                      <Switch checked={svc.enabled} onCheckedChange={(v) => put(ok, v ? 1 : 0)} />
                    </div>;
                  })}
                </div>
              </div>;
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
