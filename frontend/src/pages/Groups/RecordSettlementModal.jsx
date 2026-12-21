import React, { useState } from "react";
import {
  X,
  CheckCircle2,
  ArrowRight,
  AlertCircle,
  UploadCloud,
  FileText,
  Trash2,
} from "lucide-react";
import api from "../../services/api";

const PAYMENT_METHODS = ["Cash", "UPI", "Bank Transfer", "Debit Card", "Credit Card", "Other"];

export default function RecordSettlementModal({
  groupId,
  members = [],
  currentUser,
  initialPayerId = null,
  initialReceiverId = null,
  initialAmount = "",
  onClose,
  onSettled,
}) {
  const [payerId, setPayerId] = useState(() => initialPayerId || currentUser?.id || (members[0]?.user_id || 1));
  const [receiverId, setReceiverId] = useState(
    () =>
      initialReceiverId ||
      (members.find((m) => m.user_id !== (initialPayerId || currentUser?.id))?.user_id || 2)
  );
  const [amount, setAmount] = useState(initialAmount ? String(initialAmount) : "");
  const [paymentMethod, setPaymentMethod] = useState("UPI");
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [notes, setNotes] = useState("");
  const [proofFile, setProofFile] = useState(null);
  const [proofPreview, setProofPreview] = useState(null);
  const [isPdf, setIsPdf] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const numAmount = parseFloat(amount) || 0;
  const suggestedFull = parseFloat(initialAmount) || 0;
  const isPartial = suggestedFull > 0 && numAmount > 0 && numAmount < suggestedFull - 0.01;

  const handleFileChange = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setError("Proof file cannot exceed 10 MB.");
      return;
    }
    setProofFile(file);
    if (file.type === "application/pdf") {
      setIsPdf(true);
      setProofPreview(null);
    } else {
      setIsPdf(false);
      setProofPreview(URL.createObjectURL(file));
    }
    setError("");
  };

  const handleRemoveProof = () => {
    if (proofPreview) URL.revokeObjectURL(proofPreview);
    setProofFile(null);
    setProofPreview(null);
    setIsPdf(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (payerId === receiverId) {
      setError("Payer and receiver cannot be the same person.");
      return;
    }
    if (numAmount <= 0) {
      setError("Please enter a settlement amount greater than 0.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      let receiptUrl = null;
      if (proofFile) {
        const up = await api.uploadReceipt(proofFile);
        if (up?.receipt_url) receiptUrl = up.receipt_url;
      }

      await api.recordGroupSettlement(groupId, {
        payer_id: payerId,
        receiver_id: receiverId,
        amount: numAmount,
        payment_method: paymentMethod,
        payment_date: paymentDate,
        receipt_url: receiptUrl,
        notes: notes.trim() || null,
      });

      if (onSettled) onSettled();
      onClose();
    } catch (err) {
      setError(err.message || "Failed to record settlement.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card" style={{ maxWidth: "520px" }}>
        <div className="modal-header">
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <div className="modal-icon-badge" style={{ background: "rgba(34, 184, 160, 0.12)", color: "#0d9488" }}>
              <CheckCircle2 size={22} />
            </div>
            <div>
              <h3>Record Settlement (Settle Up)</h3>
              <p style={{ margin: 0, fontSize: "0.85rem", color: "#64748b" }}>
                Supports full or partial payments with optional payment proof
              </p>
            </div>
          </div>
          <button className="modal-close-btn" type="button" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {error && (
          <div className="auth-alert error" style={{ margin: "14px 20px 0" }}>
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="modal-body" style={{ padding: "18px 20px", maxHeight: "72vh", overflowY: "auto" }}>
            {/* Visual Settlement Flow */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                background: "var(--bg-soft, #f8fafc)",
                padding: "14px",
                borderRadius: "12px",
                border: "1px solid var(--border-color, #e2e8f0)",
                marginBottom: "16px",
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <label style={{ fontSize: "0.75rem", color: "#64748b", textTransform: "uppercase", fontWeight: 700, display: "block", marginBottom: "4px" }}>
                  Payer
                </label>
                <select
                  value={payerId}
                  onChange={(e) => setPayerId(parseInt(e.target.value, 10))}
                  style={{ width: "100%", fontSize: "0.86rem" }}
                >
                  {members.map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.full_name} {currentUser && currentUser.id === m.user_id ? "(You)" : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ padding: "0 10px", color: "#4F46E5", display: "grid", placeItems: "center" }}>
                <ArrowRight size={20} />
              </div>

              <div style={{ flex: 1, minWidth: 0 }}>
                <label style={{ fontSize: "0.75rem", color: "#64748b", textTransform: "uppercase", fontWeight: 700, display: "block", marginBottom: "4px" }}>
                  Receiver
                </label>
                <select
                  value={receiverId}
                  onChange={(e) => setReceiverId(parseInt(e.target.value, 10))}
                  style={{ width: "100%", fontSize: "0.86rem" }}
                >
                  {members.map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.full_name} {currentUser && currentUser.id === m.user_id ? "(You)" : ""}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="responsive-grid-2">
              <div className="form-group">
                <label>Amount (₹) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
                {suggestedFull > 0 && (
                  <small style={{ color: isPartial ? "#d97706" : "#0d9488", fontSize: "0.78rem", display: "block", marginTop: "4px" }}>
                    {isPartial
                      ? `Partial payment (₹${(suggestedFull - numAmount).toFixed(2)} will remain)`
                      : `Suggested balance: ₹${suggestedFull.toLocaleString("en-IN")}`}
                  </small>
                )}
              </div>

              <div className="form-group">
                <label>Payment Date *</label>
                <input
                  type="date"
                  required
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                />
              </div>
            </div>

            <div className="form-group">
              <label>Payment Method</label>
              <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>{pm}</option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label>Notes / Transaction Reference (Optional)</label>
              <input
                type="text"
                placeholder="e.g. Paid via GPay txn #98234"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label>Attach Payment Proof (Optional)</label>
              {!proofFile ? (
                <label className="receipt-upload-dropzone">
                  <input
                    type="file"
                    accept="image/png, image/jpeg, image/jpg, image/webp, application/pdf"
                    onChange={handleFileChange}
                    style={{ display: "none" }}
                  />
                  <div className="dropzone-content">
                    <div className="dropzone-icon">
                      <UploadCloud size={20} />
                    </div>
                    <div>
                      <strong>Upload Settlement Proof</strong>
                      <p>UPI screenshot, bank slip, or PDF</p>
                    </div>
                  </div>
                </label>
              ) : (
                <div className="receipt-preview-card">
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0, flex: 1 }}>
                    {proofPreview ? (
                      <img src={proofPreview} alt="Proof" className="receipt-thumbnail" />
                    ) : (
                      <div className="receipt-thumbnail pdf-thumb">
                        <FileText size={22} color="#ef4444" />
                      </div>
                    )}
                    <div className="receipt-file-info">
                      <span className="receipt-filename">{proofFile.name}</span>
                      <span className="receipt-filesize">
                        {(proofFile.size / 1024).toFixed(1)} KB • {isPdf ? "PDF" : "Image"}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="receipt-remove-btn"
                    onClick={handleRemoveProof}
                    title="Remove proof"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="modal-footer" style={{ padding: "14px 20px" }}>
            <button type="button" className="secondary-button" onClick={onClose} disabled={loading}>
              Cancel
            </button>
            <button type="submit" className="primary-button" disabled={loading}>
              {loading ? "Recording..." : "Record Payment"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
