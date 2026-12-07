import { useNavigate } from "react-router-dom";
import { Tabs } from "antd";
import { ChevronLeft, Settings2 } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import CategoriesTab from "../components/CategoriesTab";
import CostCentersTab from "../components/CostCentersTab";

export default function ExpenseSettingsPage() {
  const navigate = useNavigate();

  return (
    <div className="space-y-4">
      <button
        onClick={() => navigate("/expenses")}
        className="inline-flex items-center gap-1 text-xs text-muted hover:text-foreground transition-colors bg-transparent border-none cursor-pointer p-0"
      >
        <ChevronLeft size={13} /> Office Expenses
      </button>
      <PageHeader icon={Settings2} title="Categories & Cost Centers" subtitle="Expense heads and the offices they are charged to" />
      <Tabs
        defaultActiveKey="categories"
        items={[
          { key: "categories", label: "Categories", children: <CategoriesTab /> },
          { key: "cost-centers", label: "Cost Centers", children: <CostCentersTab /> },
        ]}
      />
    </div>
  );
}
