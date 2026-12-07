import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AppLogo } from "@/components/common/AppLogo";
import { api } from "@/lib/api";
type Shipment = { awb: string; orderId: string; status: string; serviceProvider: string; history: { activity: string; location: string; time: string }[] };
export function TrackingPage() {
  const [params] = useSearchParams();
  const [awb, setAwb] = useState(params.get("awb") || "");
  const [shipment, setShipment] = useState<Shipment | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  async function track(event: React.FormEvent) {
    event.preventDefault(); setError(""); setShipment(null); setLoading(true);
    try { const { data } = await api.get<Shipment>("/tracking-order", { params: { awb } }); setShipment(data); }
    catch (err) { setError(err instanceof Error ? err.message : "Unable to load shipment"); }
    finally { setLoading(false); }
  }
  return <div className="min-h-screen bg-background"><header className="border-b border-border-light bg-white p-5"><AppLogo /></header><main className="max-w-2xl mx-auto px-5 py-12"><h1 className="text-3xl font-semibold">Track a shipment</h1><p className="mt-2 text-muted">Enter the tracking number or order reference.</p><form onSubmit={track} className="mt-8 flex flex-wrap gap-3"><input aria-label="Tracking number" required value={awb} onChange={e=>setAwb(e.target.value)} className="flex-1 min-w-0 rounded-lg border border-border bg-white px-4 py-3" placeholder="Tracking number" maxLength={100} /><button disabled={loading} className="rounded-lg bg-primary text-white px-6 py-3 font-semibold disabled:opacity-50">{loading ? "Loading…" : "Track shipment"}</button></form>{error && <p role="alert" className="mt-5 text-red-700">{error}</p>}{shipment && <section className="mt-8 rounded-lg border border-border bg-white p-6"><p className="text-sm text-muted">{shipment.awb} · {shipment.orderId}</p><h2 className="mt-2 text-xl capitalize">{shipment.status.replace(/_/g," ")}</h2><ol className="mt-6 divide-y divide-border-light">{shipment.history.map((event,i)=><li key={i} className="py-4"><p className="font-medium">{event.activity}</p><p className="text-sm text-muted">{event.location} · {new Date(event.time).toLocaleString()}</p></li>)}</ol></section>}</main></div>;
}
