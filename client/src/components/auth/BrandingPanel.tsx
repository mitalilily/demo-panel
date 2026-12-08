import { PackageCheck, Layers3, BarChart3 } from "lucide-react";
import { AppLogo } from "@/components/common/AppLogo";
const features = [
 {icon: PackageCheck, title: 'Shipment management', detail: 'Create orders and follow every delivery.'},
 {icon: Layers3, title: 'Connected operations', detail: 'Keep pickup addresses and channels together.'},
 {icon: BarChart3, title: 'Clear reporting', detail: 'Review costs, settlements, and performance.'},
];
export function BrandingPanel() {
 return <aside className="hidden lg:flex lg:w-[44%] min-h-screen flex-col justify-between bg-[#ECF7F8] border-r border-[#D6E7EA] px-12 py-10 text-[#193A46]">
  <AppLogo size="lg" />
  <div className="max-w-md py-16"><p className="text-sm font-semibold text-[#168594] mb-5">SELLER WORKSPACE</p><h1 className="text-[42px] font-semibold leading-[1.15] tracking-tight">Your shipping.<br />In good order.</h1><p className="mt-5 text-base leading-7 text-[#536B75]">Book shipments, follow deliveries, and keep your billing organised in one place.</p>
  <div className="mt-10 space-y-6">{features.map(({icon: Icon,title,detail})=><div key={title} className="flex gap-4"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white border border-[#D6E7EA]"><Icon size={20} className="text-[#168594]" /></span><div><p className="text-sm font-semibold">{title}</p><p className="mt-1 text-sm leading-5 text-[#536B75]">{detail}</p></div></div>)}</div></div>
  <p className="text-xs text-[#536B75]">SearchCraft · SearchCraft Digital</p>
 </aside>;
}
