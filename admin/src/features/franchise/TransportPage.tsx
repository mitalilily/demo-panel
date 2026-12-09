import TransportWorkspace from "../../../../shared/TransportWorkspace";
import { api } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
export default function TransportPage() {
  const { can } = useAuth();
  return (
    <TransportWorkspace
      api={api}
      admin
      canManage={
        can(PERMISSIONS.ORDER_BOOK) || can(PERMISSIONS.INTERNATIONAL_MANAGE)
      }
      canSettle={can(PERMISSIONS.TRANSPORT_SETTLE)}
    />
  );
}
