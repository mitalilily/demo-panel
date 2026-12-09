import { CircleAlert } from "lucide-react";
export function ErrorBanner({message}:{message:string}) { return <p className="auth-error" role="alert"><CircleAlert size={17} aria-hidden="true"/>{message}</p>; }
