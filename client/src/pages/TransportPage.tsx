import TransportWorkspace from "../../../shared/TransportWorkspace";
import { api } from "@/lib/api";
export default function TransportPage({kind}:{kind:string}){return <TransportWorkspace api={api} kind={kind}/>;}
