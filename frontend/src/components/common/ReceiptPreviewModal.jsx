import React, { useState, useEffect } from "react";
import { AlertCircle, Download, ExternalLink } from "lucide-react";
import api from "../../services/api";
import { Button, Sheet } from "../../ui";

export default function ReceiptPreviewModal({ url, onClose, title = "Payment Receipt Proof" }) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [url]);

  const authorizedViewUrl = url ? api.getAuthorizedReceiptUrl(url, false) : "";
  const authorizedDownloadUrl = url ? api.getAuthorizedReceiptUrl(url, true) : "";
  const isPdf = Boolean(url && url.toLowerCase().split("?")[0].endsWith(".pdf"));

  return (
    <Sheet
      open={Boolean(url)}
      onClose={onClose}
      title={title}
      footer={
        url ? (
          <div className="flex gap-3">
            <a
              href={authorizedDownloadUrl}
              download
              className="inline-flex min-h-13 flex-1 items-center justify-center gap-2 rounded-lg bg-primary px-5 text-heading text-on-primary no-underline transition-colors hover:bg-primary-hover"
            >
              <Download size={18} aria-hidden />
              Download receipt
            </a>
            {isPdf && (
              <a
                href={authorizedViewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-13 items-center justify-center gap-2 rounded-lg bg-surface px-4 text-heading text-ink no-underline transition-colors hover:bg-surface-hover"
              >
                <ExternalLink size={18} aria-hidden />
                Open
              </a>
            )}
          </div>
        ) : undefined
      }
    >
      {url && (
        <div className="receipt-view-modal flex flex-col items-center justify-center">
          {isPdf ? (
            <iframe
              title={title}
              src={authorizedViewUrl}
              className="h-[60vh] min-h-80 w-full rounded-xl border border-line bg-surface"
            />
          ) : imgError ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center text-muted">
              <AlertCircle size={36} className="text-warn" aria-hidden />
              <p className="text-heading text-ink">Attachment unavailable</p>
              <p className="max-w-72 text-body">
                This receipt file may have been removed or is not accessible on this server.
              </p>
              <Button size="md" variant="secondary" className="mt-2" onClick={onClose}>
                Close
              </Button>
            </div>
          ) : (
            <img
              src={authorizedViewUrl}
              alt="Payment Receipt"
              onError={() => setImgError(true)}
              className="max-h-[65vh] w-full rounded-xl bg-surface object-contain"
            />
          )}
        </div>
      )}
    </Sheet>
  );
}
