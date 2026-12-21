import React, { useState, useEffect } from "react";
import { Plus, Search, Trash2, Edit2, Receipt, FileText, X } from "lucide-react";
import api from "../../services/api";
import { confirmDelete, confirmDuplicateExpense, showError, showSuccess } from "../../utils/swal";
import { CategoryIcon } from "../../utils/icons";
import ReceiptPreviewModal from "../../components/common/ReceiptPreviewModal";

export default function ExpensesPage() {
  const [expenses, setExpenses] = useState([]);
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [selectedPayment, setSelectedPayment] = useState("");
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [viewingReceiptUrl, setViewingReceiptUrl] = useState(null);

  const [formData, setFormData] = useState({
    name: "",
    amount: "",
    category: "Food",
    payment_method: "Cash",
    date: new Date().toISOString().split("T")[0],
    description: "",
  });

  const loadExpenses = async () => {
    setLoading(true);
    try {
      const data = await api.getExpenses({
        search,
        category: selectedCategory,
        payment_method: selectedPayment,
      });
      setExpenses(data || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadExpenses();
  }, [search, selectedCategory, selectedPayment]);

  const openAddModal = () => {
    setEditingItem(null);
    setFormData({
      name: "",
      amount: "",
      category: "Food",
      payment_method: "Cash",
      date: new Date().toISOString().split("T")[0],
      description: "",
    });
    setShowModal(true);
  };

  const openEditModal = (item) => {
    setEditingItem(item);
    setFormData({
      name: item.description,
      amount: item.amount,
      category: item.category_name,
      payment_method: item.payment_method || "Cash",
      date: item.transaction_date_iso || new Date().toISOString().split("T")[0],
      description: item.description || "",
    });
    setShowModal(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.name || !formData.amount) return;

    setSubmitting(true);
    try {
      if (editingItem) {
        await api.updateExpense(editingItem.id, {
          description: formData.name,
          amount: parseFloat(formData.amount),
          category_name: formData.category,
          payment_method: formData.payment_method,
          transaction_date: formData.date,
        });
      } else {
        const dupRes = await api.checkPersonalDuplicate({
          amount: parseFloat(formData.amount),
          category_name: formData.category,
          description: formData.name,
          transaction_date: formData.date,
        }).catch(() => ({ has_duplicate: false, matches: [] }));

        if (dupRes?.has_duplicate && dupRes.matches?.length > 0) {
          setSubmitting(false);
          const choice = await confirmDuplicateExpense(dupRes.matches);
          if (choice === "cancel") return;
          if (choice === "review") {
            setShowModal(false);
            setSearch(dupRes.matches[0].title || "");
            return;
          }
          setSubmitting(true);
        }

        await api.addExpense({
          name: formData.name,
          amount: parseFloat(formData.amount),
          category: formData.category,
          payment_method: formData.payment_method,
          transaction_date: formData.date,
          description: formData.description,
        });
      }
      setShowModal(false);
      setEditingItem(null);
      await loadExpenses();
      window.dispatchEvent(new Event("finmate-notifications-updated"));
      showSuccess("Expense saved successfully!");
    } catch (err) {
      showError("Error saving expense", err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id) => {
    const isConfirmed = await confirmDelete({
      title: "Delete Expense?",
      text: "This expense record will be permanently deleted.",
      confirmButtonText: "Yes, delete"
    });
    if (!isConfirmed) return;

    try {
      await api.deleteExpense(id);
      await loadExpenses();
      showSuccess("Expense deleted successfully!");
    } catch (err) {
      showError("Failed to delete", err.message);
    }
  };

  const totalExpense = expenses.reduce((sum, item) => sum + item.amount, 0);

  return (
    <div className="module-page">
      <div className="welcome-section">
        <div>
          <h2>Expenses</h2>
          <p>Track your daily spending and keep all your receipts organized.</p>
        </div>

        <button className="primary-button" onClick={openAddModal}>
          <Plus size={18} />
          Add Expense
        </button>
      </div>

      <div className="stats-grid" style={{ marginBottom: "24px" }}>
        <div className="stat-card">
          <div className="stat-top">
            <span>Total Spent</span>
            <div className="stat-icon orange">
              <Receipt size={21} />
            </div>
          </div>
          <h2>₹{totalExpense.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</h2>
          <div className="stat-footer">
            <span className="negative-change">{expenses.length} Expenses</span>
            <span>Recorded in this view</span>
          </div>
        </div>
      </div>

      <section className="panel">
        <div className="panel-heading" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div className="table-search-box">
            <Search size={16} />
            <input
              type="text"
              placeholder="Search expenses..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="filter-select"
            >
              <option value="">All Categories</option>
              <option value="Food">Food</option>
              <option value="Shopping">Shopping</option>
              <option value="Travel">Travel</option>
              <option value="Bills">Bills</option>
              <option value="Rent">Rent</option>
              <option value="Electricity">Electricity</option>
              <option value="Medical">Medical</option>
              <option value="Entertainment">Entertainment</option>
              <option value="Groceries">Groceries</option>
              <option value="Other">Other</option>
            </select>

            <select
              value={selectedPayment}
              onChange={(e) => setSelectedPayment(e.target.value)}
              className="filter-select"
            >
              <option value="">All Payments</option>
              <option value="Cash">Cash</option>
              <option value="UPI">UPI</option>
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="Debit Card">Debit Card</option>
              <option value="Credit Card">Credit Card</option>
              <option value="Other">Other</option>
            </select>
          </div>
        </div>

        {/* Mobile Friendly Expenses Cards */}
        <div className="mobile-tx-feed" style={{ marginTop: "14px" }}>
          {expenses.length === 0 ? (
            <div className="empty-tx-mobile">
              <div className="empty-tx-icon">
                <Receipt size={24} />
              </div>
              <h5>{loading ? "Loading expenses..." : "No expenses found"}</h5>
              <p>Tap below to record an expense.</p>
              <button type="button" className="empty-add-btn" onClick={openAddModal}>
                + Add Expense
              </button>
            </div>
          ) : (
            expenses.map((exp) => (
              <div className="mobile-tx-card" key={exp.id}>
                <div className="mobile-tx-avatar" style={{ backgroundColor: "#EEF2FF", color: "#4F46E5" }}>
                  <CategoryIcon name={exp.category_name || exp.description} size={17} />
                </div>
                <div className="mobile-tx-info">
                  <strong className="mobile-tx-title">{exp.description}</strong>
                  <div className="mobile-tx-meta">
                    <span className="mobile-tx-cat">{exp.category_name}</span>
                    <span className="mobile-tx-dot">•</span>
                    <span className="mobile-tx-date">{exp.transaction_date}</span>
                    {exp.payment_method && (
                      <>
                        <span className="mobile-tx-dot">•</span>
                        <span className="mobile-tx-payment">{exp.payment_method}</span>
                      </>
                    )}
                  </div>
                </div>
                <div className="mobile-tx-right">
                  <span className="mobile-tx-amount expense">
                    -₹{exp.amount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </span>
                  <div style={{ display: "flex", gap: "6px", marginTop: "4px" }}>
                    {exp.receipt_url && (
                      <button
                        type="button"
                        className="icon-button"
                        style={{ width: "28px", height: "28px", color: "#4F46E5" }}
                        onClick={() => setViewingReceiptUrl(exp.receipt_url)}
                        title="View Receipt"
                      >
                        <FileText size={13} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="icon-button"
                      style={{ width: "28px", height: "28px" }}
                      onClick={() => openEditModal(exp)}
                      title="Edit"
                    >
                      <Edit2 size={13} />
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      style={{ width: "28px", height: "28px", color: "#dc2626" }}
                      onClick={() => handleDelete(exp.id)}
                      title="Delete"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop Detailed Table */}
        <div className="desktop-table-container">
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>TRANSACTION</th>
                  <th>CATEGORY</th>
                  <th>DATE</th>
                  <th>PAYMENT METHOD</th>
                  <th>AMOUNT</th>
                  <th>ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {expenses.length === 0 ? (
                  <tr>
                    <td colSpan="6" style={{ textAlign: "center", padding: "32px", color: "#8a90a2" }}>
                      {loading ? "Loading expenses..." : "No expenses match the filter criteria."}
                    </td>
                  </tr>
                ) : (
                  expenses.map((exp) => (
                    <tr key={exp.id}>
                      <td>
                        <div className="transaction-name">
                          <span className="tx-table-icon" style={{ backgroundColor: "#EEF2FF", color: "#4F46E5" }}>
                            <CategoryIcon name={exp.category_name || exp.description} size={15} />
                          </span>
                          <strong>{exp.description}</strong>
                        </div>
                      </td>
                      <td>
                        <span className="payment-badge">
                          {exp.category_name}
                        </span>
                      </td>
                      <td>{exp.transaction_date}</td>
                      <td>
                        <span className="payment-badge" style={{ background: "#EEF2FF", color: "#4F46E5" }}>
                          {exp.payment_method}
                        </span>
                      </td>
                      <td className="amount tabular-nums" style={{ color: "#DC2626", fontWeight: "700" }}>
                        -₹{exp.amount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: "6px" }}>
                          {exp.receipt_url && (
                            <button
                              type="button"
                              className="secondary-button"
                              style={{ padding: "6px 8px", color: "#4F46E5" }}
                              onClick={() => setViewingReceiptUrl(exp.receipt_url)}
                              title="View Receipt"
                            >
                              <FileText size={14} />
                            </button>
                          )}
                          <button
                            className="secondary-button"
                            style={{ padding: "6px 8px" }}
                            onClick={() => openEditModal(exp)}
                            title="Edit Expense"
                          >
                            <Edit2 size={14} />
                          </button>
                          <button
                            className="delete-row-btn"
                            onClick={() => handleDelete(exp.id)}
                            title="Delete Expense"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="expense-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-heading">
              <div>
                <h2>{editingItem ? "Edit Expense Record" : "Add New Expense"}</h2>
                <p>Record your daily spending.</p>
              </div>
              <button onClick={() => setShowModal(false)}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSubmit}>
              <label>Expense Title</label>
              <input
                required
                placeholder="e.g. Grocery Shopping, Fuel"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              />

              <label>Amount (₹)</label>
              <input
                required
                type="number"
                min="0.01"
                step="0.01"
                placeholder="Enter amount"
                value={formData.amount}
                onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
              />

              <label>Category</label>
              <select
                value={formData.category}
                onChange={(e) => setFormData({ ...formData, category: e.target.value })}
              >
                <option value="Food">Food</option>
                <option value="Shopping">Shopping</option>
                <option value="Travel">Travel</option>
                <option value="Bills">Bills</option>
                <option value="Rent">Rent</option>
                <option value="Electricity">Electricity</option>
                <option value="Medical">Medical</option>
                <option value="Entertainment">Entertainment</option>
                <option value="Education">Education</option>
                <option value="Groceries">Groceries</option>
                <option value="Other">Other</option>
              </select>

              <label>Payment Method</label>
              <select
                value={formData.payment_method}
                onChange={(e) => setFormData({ ...formData, payment_method: e.target.value })}
              >
                <option value="Cash">Cash</option>
                <option value="UPI">UPI</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Debit Card">Debit Card</option>
                <option value="Credit Card">Credit Card</option>
                <option value="Other">Other</option>
              </select>

              <label>Date</label>
              <input
                required
                type="date"
                value={formData.date}
                onChange={(e) => setFormData({ ...formData, date: e.target.value })}
              />

              <button type="submit" className="primary-button modal-submit" disabled={submitting}>
                {submitting ? "Saving..." : editingItem ? "Update Expense" : "Save Expense"}
              </button>
            </form>
          </div>
        </div>
      )}

      <ReceiptPreviewModal
        url={viewingReceiptUrl}
        onClose={() => setViewingReceiptUrl(null)}
      />
    </div>
  );
}
