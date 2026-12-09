import { Loader2, ArrowRight } from "lucide-react";
export function SubmitButton({loading,label,disabled=false}:{loading:boolean;label:string;disabled?:boolean}) {
  return <button type="submit" className="auth-submit" disabled={loading||disabled}>{loading?<><Loader2 size={18} className="animate-spin"/>Signing in…</>:<>{label}<ArrowRight size={18}/></>}</button>;
}
