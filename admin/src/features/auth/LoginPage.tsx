import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Mail, LockKeyhole, Eye, EyeOff, Loader2, ArrowRight } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useLogin } from "@/features/auth/queries";
import { AppLogo } from "@/components/common/AppLogo";
import LogisticsWorld from "../../../../shared/LogisticsWorld";
export default function LoginPage() {
  const navigate=useNavigate(), {login,user}=useAuth();
  const [email,setEmail]=useState(""), [password,setPassword]=useState(""), [showPassword,setShowPassword]=useState(false);
  const mutation=useLogin(), loading=mutation.isPending, error=mutation.error?.message;
  useEffect(()=>{ if(user) navigate("/",{replace:true}); },[user,navigate]);
  async function submit(event:React.FormEvent) { event.preventDefault(); mutation.reset(); try { const result=await mutation.mutateAsync({email:email.trim(),password});login(result.user);navigate("/",{replace:true}); } catch { /* mutation renders the error */ } }
  return <div className="searchcraft-auth auth-admin">
    <aside className="auth-showcase">
      <AppLogo size="lg"/>
      <div className="auth-showcase-story"><h2>Keep the whole<br/>network in view</h2><p>Manage shipments, support sellers, and stay on top of the numbers.</p><LogisticsWorld/></div>
      <footer><span className="auth-route-mark" aria-hidden="true"/>Every shipment. Every detail.</footer>
    </aside>
    <main className="auth-main" id="auth-content">
      <div className="auth-mobile-brand"><AppLogo size="md"/></div>
      <div className="auth-form auth-form-content"><h1>Admin sign-in</h1><p className="auth-description">Your SearchCraft operations workspace.</p>
        <form onSubmit={submit} aria-busy={loading}>
          <label htmlFor="admin-email">Email address</label><div className="auth-input"><Mail size={18} aria-hidden="true"/><input id="admin-email" name="email" type="email" autoComplete="username" spellCheck={false} placeholder="you@company.com" value={email} onChange={e=>setEmail(e.target.value)} required aria-describedby={error?"admin-login-error":undefined}/></div>
          <div className="auth-label-row"><label htmlFor="admin-password">Password</label><Link to="/forgot-password">Forgot password?</Link></div>
          <div className="auth-input"><LockKeyhole size={18} aria-hidden="true"/><input id="admin-password" name="password" type={showPassword?"text":"password"} autoComplete="current-password" placeholder="Enter your password" value={password} onChange={e=>setPassword(e.target.value)} required aria-describedby={error?"admin-login-error":undefined}/><button type="button" aria-label={showPassword?"Hide password":"Show password"} aria-pressed={showPassword} onClick={()=>setShowPassword(p=>!p)}>{showPassword?<EyeOff size={18}/>:<Eye size={18}/>}</button></div>
          {error&&<p className="auth-error" id="admin-login-error" role="alert">{error}</p>}
          <button className="auth-submit" type="submit" disabled={loading}>{loading?<><Loader2 size={18} className="animate-spin"/>Signing in…</>:<>Sign in<ArrowRight size={18}/></>}</button>
        </form><p className="auth-help">Access is managed by your SearchCraft administrator.</p>
      </div><footer className="auth-footer">© {new Date().getFullYear()} SearchCraft Digital</footer>
    </main>
  </div>;
}
