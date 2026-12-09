import type { SelectHTMLAttributes } from "react";
import { ChevronDown } from "lucide-react";
type Props=Omit<SelectHTMLAttributes<HTMLSelectElement>,"value"|"onChange"> & {value:string;onChange:(value:string)=>void;options:{value:string;label:string}[]};
export default function FilterSelect({value,onChange,options,...props}:Props) {
 return <div className="relative"><select {...props} value={value} onChange={event=>onChange(event.target.value)} className="workspace-native-select w-full pl-3 pr-8 rounded-lg border bg-background text-foreground appearance-none cursor-pointer" data-active={value!==""}>{options.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select><ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted"/></div>;
}
