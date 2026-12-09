import { AppLogo } from "@/components/common/AppLogo";
import LogisticsWorld from "../../../../shared/LogisticsWorld";
export function BrandingPanel() {
  return <aside className="auth-showcase">
    <AppLogo size="lg" />
    <div className="auth-showcase-story">
      <h2>From your warehouse<br />to their doorstep</h2>
      <p>Ship orders, follow deliveries, and keep every rupee accounted for.</p>
      <LogisticsWorld />
    </div>
    <footer><span className="auth-route-mark" aria-hidden="true" />Your next delivery starts here</footer>
  </aside>;
}
