import { Modal, Button } from "antd";
import { Download, ExternalLink, Maximize2, Minimize2 } from "lucide-react";
import { useState } from "react";

interface DocumentPreviewModalProps {
  open: boolean;
  onClose: () => void;
  url: string;
  title: string;
  mime?: string;
}

/**
 * Dialog that previews one KYC document.
 *
 * A PDF carries its own viewer chrome (toolbar, thumbnails, zoom) and reads
 * best with as much room as it can get, so by default it opens near full
 * viewport. An image is small and compact — a wide dialog around a passport
 * photo just looks odd — so it keeps the old 720px frame. Both can be
 * stretched to 95vw with the maximise button, which also uncaps the PDF's
 * height on devices where the dialog's own padding was eating pixels.
 */
export function DocumentPreviewModal({
  open,
  onClose,
  url,
  title,
  mime,
}: DocumentPreviewModalProps) {
  const isImage = mime?.startsWith("image/");
  const [fullscreen, setFullscreen] = useState(false);

  const dialogWidth = fullscreen ? "95vw" : isImage ? 720 : "min(1200px, 95vw)";

  return (
    <Modal
      open={open}
      onCancel={() => {
        setFullscreen(false);
        onClose();
      }}
      title={
        <div className="flex items-center justify-between gap-2 pr-8">
          <span className="truncate">{title}</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => window.open(url, "_blank", "noopener")}
              title="Open in a new tab"
              className="rounded p-1 text-muted transition-colors hover:bg-primary-bg hover:text-foreground"
            >
              <ExternalLink size={14} />
            </button>
            <button
              type="button"
              onClick={() => setFullscreen((f) => !f)}
              title={fullscreen ? "Shrink" : "Fill screen"}
              className="rounded p-1 text-muted transition-colors hover:bg-primary-bg hover:text-foreground"
            >
              {fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
          </div>
        </div>
      }
      width={dialogWidth}
      centered
      destroyOnClose
      footer={
        <a href={url} download>
          <Button icon={<Download size={14} />}>Download</Button>
        </a>
      }
      styles={{ body: { padding: 0 } }}
    >
      {isImage ? (
        <div className="flex min-h-[300px] items-center justify-center rounded-b-lg bg-surface-muted p-2">
          <img
            src={url}
            alt={title}
            className="max-w-full rounded object-contain"
            style={{ maxHeight: fullscreen ? "85vh" : "65vh" }}
          />
        </div>
      ) : (
        // No wrapper padding — the PDF viewer owns the whole surface. Appending
        // "#view=FitH" opens the document fitted to width instead of ~40%.
        <iframe
          src={`${url}#view=FitH`}
          title={title}
          className="block w-full rounded-b-lg border-0 bg-surface-muted"
          style={{ height: fullscreen ? "90vh" : "82vh" }}
        />
      )}
    </Modal>
  );
}
