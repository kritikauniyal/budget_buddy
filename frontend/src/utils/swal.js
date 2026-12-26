import Swal from "sweetalert2";
import "sweetalert2/dist/sweetalert2.min.css";

// Mount SweetAlert inside the topmost open <dialog> (top-layer) when a Sheet is open
// so the native modal dialog never blocks clicks or focus on the alert.
const getSwalTarget = () => {
  const dialogs = document.querySelectorAll("dialog[open]");
  return dialogs.length ? dialogs[dialogs.length - 1] : document.body;
};

// Styled reusable confirmation dialog for all delete operations
export const confirmDelete = async ({
  title = "Are you sure?",
  text = "You won't be able to revert this!",
  confirmButtonText = "Yes, delete it!",
  cancelButtonText = "Cancel"
} = {}) => {
  const result = await Swal.fire({
    target: getSwalTarget(),
    title,
    text,
    icon: "warning",
    showCancelButton: true,
    confirmButtonColor: "#ef4444",
    cancelButtonColor: "#64748b",
    confirmButtonText,
    cancelButtonText,
    reverseButtons: true,
    focusCancel: true,
    background: "#ffffff",
    customClass: {
      popup: "swal-mobile-popup",
      title: "swal-mobile-title",
      confirmButton: "swal-mobile-btn-danger",
      cancelButton: "swal-mobile-btn-cancel"
    }
  });

  return result.isConfirmed;
};

// Generic confirmation for actions like logout or decline
export const confirmAction = async ({
  title = "Are you sure?",
  text = "",
  confirmButtonText = "Yes, proceed",
  cancelButtonText = "Cancel",
  icon = "question",
  confirmButtonColor = "#6366f1"
} = {}) => {
  const result = await Swal.fire({
    target: getSwalTarget(),
    title,
    text,
    icon,
    showCancelButton: true,
    confirmButtonColor,
    cancelButtonColor: "#64748b",
    confirmButtonText,
    cancelButtonText,
    reverseButtons: true,
    focusCancel: true,
    background: "#ffffff",
    customClass: {
      popup: "swal-mobile-popup",
      title: "swal-mobile-title"
    }
  });

  return result.isConfirmed;
};

// Success Toast / Alert
export const showSuccess = (title, text = "", timer = 2200) => {
  return Swal.fire({
    target: getSwalTarget(),
    icon: "success",
    title,
    text,
    timer,
    timerProgressBar: true,
    showConfirmButton: false,
    toast: true,
    position: "top-end"
  });
};

// Error Alert
export const showError = (title, text = "") => {
  return Swal.fire({
    target: getSwalTarget(),
    icon: "error",
    title,
    text,
    confirmButtonColor: "#6366f1"
  });
};

// Duplicate Expense Warning Dialog ("Continue Anyway", "Review Existing Expense", "Cancel")
export const confirmDuplicateExpense = async (matches = []) => {
  const esc = (str) =>
    String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const rowsHtml = (matches || [])
    .slice(0, 3)
    .map((m) => {
      const amtText =
        m.amount != null
          ? `₹${Number(m.amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`
          : "Pending Amount";
      const statusBadge =
        m.status === "pending_amount"
          ? `<span style="display:inline-block;margin-left:6px;padding:1px 6px;border-radius:999px;background:#fef3c7;color:#92400e;font-size:11px;font-weight:700;">Pending</span>`
          : "";
      const payerPart = m.paid_by_name ? ` • Paid by ${esc(m.paid_by_name)}` : "";
      const reasonLine = m.match_reason
        ? `<div style="color:#64748b;font-size:11px;margin-top:3px;">${esc(m.match_reason)}</div>`
        : "";
      return `
      <div style="text-align:left;padding:8px 10px;border:1px solid #e2e8f0;border-radius:8px;margin-top:6px;background:#f8fafc;font-size:13px;">
        <div style="font-weight:700;color:#0f172a;">${esc(m.title || m.description || "Expense")}${statusBadge}</div>
        <div style="color:#475569;margin-top:2px;">
          ${amtText} • ${esc(m.date || "")} • ${esc(m.category || m.category_name || "Other")} • ${esc(m.payment_method || "UPI")}${payerPart}
        </div>
        ${reasonLine}
      </div>`;
    })
    .join("");

  const result = await Swal.fire({
    target: getSwalTarget(),
    title: "Possible Duplicate Expense",
    html: `<p style="margin:0 0 8px;font-size:14px;color:#475569;">An expense with similar details already exists. Do you want to continue?</p>${rowsHtml}`,
    icon: "warning",
    showCancelButton: true,
    showDenyButton: true,
    confirmButtonText: "Continue Anyway",
    denyButtonText: "Review Existing Expense",
    cancelButtonText: "Cancel",
    confirmButtonColor: "#4F46E5",
    denyButtonColor: "#0D9488",
    cancelButtonColor: "#64748b",
    customClass: {
      popup: "swal-mobile-popup",
      title: "swal-mobile-title"
    }
  });

  if (result.isConfirmed) return "continue";
  if (result.isDenied) return "review";
  return "cancel";
};

export default Swal;

