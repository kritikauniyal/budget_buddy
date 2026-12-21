import React, { useState, useEffect } from "react";
import { FileText, Download, ExternalLink, AlertCircle, X } from "lucide-react";
import api from "../../services/api";

export default function ReceiptPreviewModal({ url, onClose, title = "Payment Receipt Proof" }) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [url]);

  if (!url) return null;

  const authorizedViewUrl = api.getAuthorizedReceiptUrl(url, false);
  const authorizedDownloadUrl = api.getAuthorizedReceiptUrl(url, true);
  const isPdf = url.toLowerCase().split("?")[0].endsWith(".pdf");

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card receipt-view-modal" style={{ maxWidth: "540px" }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <FileText size={20} color="#4F46E5" />
            <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700 }}>{title}</h3>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <a
              href={authorizedDownloadUrl}
              download
              className="secondary-button"
              style={{ padding: "5px 10px", fontSize: "0.78rem", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "5px" }}
            >
              <Download size={14} /> Download
            </a>
            <button
              type="button"
              className="modal-close-button"
              onClick={onClose}
              aria-label="Close receipt preview"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="modal-body" style={{ textAlign: "center", padding: "18px" }}>
          {isPdf ? (
            <div style={{ padding: "26px 12px" }}>
              <FileText size={44} color="#DC2626" style={{ margin: "0 auto 12px" }} />
              <p style={{ fontWeight: 600, marginBottom: "14px" }}>PDF Document Attached</p>
              <a
                href={authorizedViewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="primary-button"
                style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "6px" }}
              >
                <ExternalLink size={15} /> Open PDF Receipt
              </a>
            </div>
          ) : imgError ? (
            <div style={{ padding: "28px 14px", color: "var(--text-muted, #64748b)" }}>
              <AlertCircle size={40} color="#f59e0b" style={{ margin: "0 auto 10px" }} />
              <p style={{ fontWeight: 600, margin: "0 0 6px" }}>Attachment Unavailable</p>
              <p style={{ fontSize: "0.84rem", margin: 0 }}>
                This receipt file may have been removed or is not accessible on this server.
              </p>
            </div>
          ) : (
            <img
              src={authorizedViewUrl}
              alt="Payment Receipt"
              onError={() => setImgError(true)}
              style={{ maxWidth: "100%", maxHeight: "68vh", borderRadius: "10px", objectFit: "contain" }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
