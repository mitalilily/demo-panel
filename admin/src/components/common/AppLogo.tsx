import { Link } from 'react-router-dom';
import logo from '@/assets/demo-panel-logo.jpg';
type Props = { size?: 'sm' | 'md' | 'lg'; showText?: boolean; label?: string; textClassName?: string; to?: string; className?: string };
export function AppLogo({ size = 'md', showText = true, label, textClassName = '', to = '/', className = '' }: Props) {
 const height = size === 'lg' ? 48 : size === 'md' ? 40 : 34;
 const content = <span className={`inline-flex items-center gap-2.5 shrink-0 ${textClassName}`}><img src={logo} alt="SearchCraft Digital" style={{ width: height, height }} className="rounded-lg object-cover border border-black/5" />{showText && <span className="leading-tight"><span className="block text-[16px] font-semibold tracking-tight">SearchCraft</span><span className="block text-[9px] uppercase tracking-[0.12em] opacity-70">{label || 'Your logistics partner'}</span></span>}</span>;
 return to ? <Link to={to} className={`inline-flex items-center no-underline text-inherit ${className}`}>{content}</Link> : <span className={className}>{content}</span>;
}
