import { useState } from "react";
import { Link } from "react-router-dom";
import { Eye, EyeOff, Mail, LockKeyhole } from "lucide-react";
import { GoogleButton } from "./GoogleButton";
import { ErrorBanner } from "./ErrorBanner";
import { SubmitButton } from "./SubmitButton";
import type { User } from "@/contexts/AuthContext";
type LoginMethod = "otp" | "password";
interface Props {
  loginMethod: LoginMethod; identifier: string; initialPassword?: string; loading: boolean; error: string | null;
  onLoginMethodChange: (method: LoginMethod) => void; onIdentifierChange: (value: string) => void;
  onOtpSubmit: (event: React.FormEvent) => void; onPasswordSubmit: (password: string) => void;
  onGoogleSuccess: (user: User, isNewUser?: boolean) => void;
}
export function IdentifierStep({loginMethod,identifier,initialPassword="",loading,error,onLoginMethodChange,onIdentifierChange,onOtpSubmit,onPasswordSubmit,onGoogleSuccess}:Props) {
  const [password,setPassword] = useState(initialPassword), [showPassword,setShowPassword] = useState(false), [googleLoading,setGoogleLoading] = useState(false);
  function submit(event:React.FormEvent) { if(loginMethod==="otp") return onOtpSubmit(event); event.preventDefault(); onPasswordSubmit(password); }
  return <div className="auth-form-content">
    <h1>Seller sign-in</h1>
    <p className="auth-description">Continue to your shipments, tracking and billing.</p>
    {Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID) && <div className="auth-google"><GoogleButton onSuccess={onGoogleSuccess} disabled={loading} onLoadingChange={setGoogleLoading}/><p>or use your account details</p></div>}
    {import.meta.env.VITE_OTP_ENABLED === "true" && <div className="auth-methods" aria-label="Sign-in method">{(["password","otp"] as const).map(method=><button key={method} type="button" aria-pressed={method===loginMethod} onClick={()=>onLoginMethodChange(method)}>{method==="password"?"Password":"Email code"}</button>)}</div>}
    <form onSubmit={submit} aria-busy={loading}>
      <label htmlFor="seller-identifier">{loginMethod==="otp"?"Email address":"Email or phone number"}</label>
      <div className="auth-input"><Mail size={18} aria-hidden="true"/><input id="seller-identifier" name="identifier" type={loginMethod==="otp"?"email":"text"} inputMode="email" autoComplete="username" spellCheck={false} value={identifier} onChange={e=>onIdentifierChange(e.target.value)} placeholder="you@company.com" required aria-describedby={error?"seller-login-error":undefined}/></div>
      {loginMethod==="password" && <>
        <div className="auth-label-row"><label htmlFor="seller-password">Password</label><Link to={identifier.includes("@")?`/forgot-password?email=${encodeURIComponent(identifier.trim())}`:"/forgot-password"}>Forgot password?</Link></div>
        <div className="auth-input"><LockKeyhole size={18} aria-hidden="true"/><input id="seller-password" name="password" type={showPassword?"text":"password"} autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required maxLength={128} placeholder="Enter your password" aria-describedby={error?"seller-login-error":undefined}/><button type="button" onClick={()=>setShowPassword(p=>!p)} aria-label={showPassword?"Hide password":"Show password"} aria-pressed={showPassword}>{showPassword?<EyeOff size={18}/>:<Eye size={18}/>}</button></div>
      </>}
      {error && <div id="seller-login-error"><ErrorBanner message={error}/></div>}
      <SubmitButton loading={loading} disabled={googleLoading} label={loginMethod==="otp"?"Send sign-in code":"Sign in"}/>
    </form>
    <p className="auth-help">Need an account? Contact your workspace administrator.</p>
  </div>;
}
