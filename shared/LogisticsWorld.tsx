import { lazy, Suspense, useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Pause, Play } from "lucide-react";

const WorldCanvas = lazy(() => import("./WorldCanvas"));

export default function LogisticsWorld() {
  const [paused, setPaused] = useState(false);
  const [angle, setAngle] = useState(0);
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 900px)");
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => { setEnabled(desktop.matches); if(motion.matches)setPaused(true); };
    update();
    desktop.addEventListener("change", update);
    motion.addEventListener("change", update);
    return () => { desktop.removeEventListener("change", update); motion.removeEventListener("change", update); };
  }, []);
  return (
    <div className="auth-world">
      <div className="auth-world-canvas" role="img" aria-label="A rotating miniature world connecting warehouses, road deliveries and air freight">
        <div className="world-fallback" aria-hidden="true"><div /><span /></div>
        {enabled && <Suspense fallback={null}><WorldCanvas paused={paused} angle={angle} /></Suspense>}
      </div>
      <div className="world-caption world-caption--book"><span />Book shipments</div>
      <div className="world-caption world-caption--track"><span />Track deliveries</div>
      <div className="world-caption world-caption--cod"><span />Reconcile COD</div>
      <div className="world-controls" aria-label="3D world controls">
        <button type="button" aria-label="Rotate world left" onClick={() => { setPaused(true); setAngle(a => a - Math.PI / 5); }}><ArrowLeft size={16} /></button>
        <button type="button" aria-label={paused ? "Play world rotation" : "Pause world rotation"} aria-pressed={paused} onClick={() => setPaused(p => !p)}>{paused ? <Play size={15} /> : <Pause size={15} />}</button>
        <button type="button" aria-label="Rotate world right" onClick={() => { setPaused(true); setAngle(a => a + Math.PI / 5); }}><ArrowRight size={16} /></button>
      </div>
    </div>
  );
}
