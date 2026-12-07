import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { LabelSettings } from "./types";
import { LABEL_TEMPLATES } from "./config";

export default function LabelPreview({ settings }: { settings: Partial<LabelSettings> }) {
  const [document, setDocument] = useState<{ html: string; width: number; height: number }>();
  const [error, setError] = useState(false);
  const [width, setWidth] = useState(400);
  const container = useRef<HTMLDivElement>(null);
  const template = LABEL_TEMPLATES.find(item => item.id === settings.templateId) ?? LABEL_TEMPLATES[0];
  const serialized = JSON.stringify(settings);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setError(false);
      void api.post("/label-settings/preview", JSON.parse(serialized), { signal: controller.signal })
        .then(response => setDocument(response.data))
        .catch(() => { if (!controller.signal.aborted) setError(true); });
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [serialized]);
  useEffect(() => {
    if (!container.current) return;
    const observer = new ResizeObserver(entries => setWidth(entries[0].contentRect.width));
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  const scale = document ? width / document.width : 1;
  return <div className="sticky top-6">
    <h3 className="mb-2 text-sm font-bold text-foreground">Live Preview</h3>
    <p className="text-sm font-semibold text-foreground">{template.title}</p>
    <p className="mb-3 text-xs leading-5 text-muted">{template.description}</p>
    <div ref={container} className="max-w-[520px]">
      {error ? <p role="alert" className="text-sm text-red-600">Label preview could not be loaded. Try changing the template again.</p> : document ?
        <div className="relative overflow-hidden bg-white" style={{ height: document.height * scale }}>
          <iframe title={`${template.title} label preview`} sandbox="" srcDoc={document.html}
            style={{ width: document.width, height: document.height, border: 0, transform: `scale(${scale})`, transformOrigin: "top left" }} />
        </div> : <div className="aspect-[2/3] animate-pulse bg-white" aria-label="Loading label preview" />}
    </div>
  </div>;
}
