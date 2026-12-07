import { useState } from "react";
import { Spin, message } from "antd";
import { FileText, ImageIcon } from "lucide-react";
import { api } from "../../lib/api";

/** File name link; opens the bill or document in a new tab (same blob approach as KYC documents). */
export default function FileLink({ path, attachment }: { path: string; attachment: { name: string; contentType: string } }) {
  const [opening, setOpening] = useState(false);

  const open = async () => {
    // Open the tab synchronously so the popup blocker allows it, then point it at the file
    const tab = window.open("", "_blank");
    setOpening(true);
    try {
      const { data } = await api.get(path, { responseType: "blob" });
      const url = URL.createObjectURL(data);
      if (tab) tab.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      tab?.close();
      message.error(`Couldn't open ${attachment.name}`);
    } finally {
      setOpening(false);
    }
  };

  return (
    <button
      type="button"
      onClick={open}
      className="flex items-center gap-1.5 min-w-0 max-w-full text-sm text-primary hover:underline text-left"
      title={`Open ${attachment.name}`}
    >
      {opening ? (
        <Spin size="small" />
      ) : attachment.contentType.startsWith("image/") ? (
        <ImageIcon className="w-3.5 h-3.5 shrink-0" />
      ) : (
        <FileText className="w-3.5 h-3.5 shrink-0" />
      )}
      <span className="truncate min-w-0">{attachment.name}</span>
    </button>
  );
}
