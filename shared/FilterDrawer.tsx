import { type ReactNode } from "react";
import { Button, Drawer } from "antd";
import LabeledFilter from "./LabeledFilter";

interface Props {
  filters: { key:string; label:string; render:ReactNode }[];
  activeCount:number;
  onClose:()=>void;
  onApply?:()=>void;
  onClearAll?:()=>void;
}
export default function FilterDrawer({filters,activeCount,onClose,onApply,onClearAll}:Props) {
  return <Drawer open placement="bottom" height="min(85dvh, 720px)" onClose={onClose} title={activeCount?`Filters (${activeCount} active)`:"Filters"} rootClassName="workspace-filter-drawer"
    styles={{body:{padding:20,overscrollBehavior:"contain"},header:{padding:"20px"},footer:{padding:20}}}
    footer={<div className="workspace-filter-footer">{onClearAll&&<Button onClick={()=>{onClearAll();onClose();}}>Clear filters</Button>}<Button type="primary" onClick={()=>{onApply?.();onClose();}}>Show results</Button></div>}>
    <div className="workspace-filter-drawer-fields">{filters.map(filter=><div key={filter.key}><LabeledFilter label={filter.label}>{filter.render}</LabeledFilter></div>)}</div>
  </Drawer>;
}
