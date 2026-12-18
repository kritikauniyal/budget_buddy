import React, { useState } from "react";
import { X, Users, Plus, Trash2, Smartphone, Mail, Phone, User } from "lucide-react";
import api from "../../services/api";
import { getGroupVisuals } from "../../utils/icons";

const GROUP_TYPES = [
  { id: "Friends", name: "Friends" },
  { id: "Trip", name: "Trip / Travel" },
  { id: "Roommates", name: "Roommates" },
  { id: "Family", name: "Family" },
  { id: "Office", name: "Office / Work" },
  { id: "Other", name: "Other" },
];

export default function CreateGroupModal({ onClose, onGroupCreated }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [groupType, setGroupType] = useState("Friends");
  const [currency] = useState("₹");

  // Friends to invite (supports guest name-only like "Chhotu", phone, or email)
  const [contacts, setContacts] = useState([]);
  const [manualName, setManualName] = useState("");
  const [manualEmail, setManualEmail] = useState("");
  const [manualPhone, setManualPhone] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [contactNotice, setContactNotice] = useState("");

  const handleImportDeviceContacts = async () => {
    setContactNotice("");
    if ("contacts" in navigator && "ContactsManager" in window) {
      try {
        const props = ["name", "email", "tel"];
        const selected = await navigator.contacts.select(props, { multiple: true });
        if (selected && selected.length > 0) {
          const imported = selected
            .map((c) => ({
              name: c.name && c.name[0] ? c.name[0] : "",
              email: c.email && c.email[0] ? c.email[0] : "",
              phone: c.tel && c.tel[0] ? c.tel[0] : "",
            }))
            .filter((c) => c.name || c.email || c.phone);

          setContacts((prev) => [...prev, ...imported]);
          setContactNotice(`Imported ${imported.length} contact(s).`);
        }
      } catch {
        setContactNotice("Contact picker was cancelled or unavailable.");
      }
    } else {
      setContactNotice("Enter your friend's name (and optional phone or email) below.");
    }
  };

  const handleAddManualContact = (e) => {
    e.preventDefault();
    if (!manualName.trim() && !manualEmail.trim() && !manualPhone.trim()) {
      setError("Please enter your friend's name, email, or phone number.");
      return;
    }
    setError("");
    setContacts((prev) => [
      ...prev,
      {
        name: manualName.trim() || manualEmail.split("@")[0] || manualPhone.trim(),
        email: manualEmail.trim() || null,
        phone: manualPhone.trim() || null,
      },
    ]);
    setManualName("");
    setManualEmail("");
    setManualPhone("");
  };

  const handleRemoveContact = (index) => {
    setContacts((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Please enter a group name.");
      return;
    }

    // Include unsaved manual input if user typed a friend's name and clicked Create directly
    const finalContacts = [...contacts];
    if (manualName.trim() || manualEmail.trim() || manualPhone.trim()) {
      finalContacts.push({
        name: manualName.trim() || manualEmail.split("@")[0] || manualPhone.trim(),
        email: manualEmail.trim() || null,
        phone: manualPhone.trim() || null,
      });
    }

    setLoading(true);
    setError("");
    try {
      const created = await api.createGroup({
        name: name.trim(),
        description: description.trim() || null,
        group_type: groupType,
        currency,
        contacts_to_invite: finalContacts,
      });

      if (onGroupCreated) {
        onGroupCreated(created);
      }
      onClose();
    } catch (err) {
      setError(err.message || "Failed to create group.");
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
      <div className="modal-card" style={{ maxWidth: "580px" }}>
        <div className="modal-header">
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <div className="modal-icon-badge" style={{ background: "#EEF2FF", color: "#4F46E5" }}>
              <Users size={20} />
            </div>
            <div>
              <h3>Create New Group</h3>
              <p style={{ margin: 0, fontSize: "0.82rem", color: "#64748B" }}>
                Split shared bills, trips, and household expenses cleanly
              </p>
            </div>
          </div>
          <button className="modal-close-btn" type="button" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {error && (
          <div className="auth-alert error" style={{ margin: "14px 20px 0" }}>
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="modal-body" style={{ maxHeight: "65vh", overflowY: "auto", padding: "18px 20px" }}>
            <div className="form-group">
              <label>Group Name *</label>
              <input
                type="text"
                required
                placeholder="e.g. Goa Trip, Flat 402"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label>Group Type</label>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "8px", marginTop: "4px" }}>
                {GROUP_TYPES.map((t) => {
                  const { Icon } = getGroupVisuals(t.id);
                  const active = groupType === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setGroupType(t.id)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                        padding: "9px 10px",
                        borderRadius: "10px",
                        border: active ? "1.5px solid #4F46E5" : "1px solid #E2E8F0",
                        background: active ? "#EEF2FF" : "#FFFFFF",
                        fontWeight: active ? 600 : 500,
                        color: active ? "#172554" : "#475569",
                        cursor: "pointer",
                        fontSize: "0.82rem",
                      }}
                    >
                      <Icon size={15} color={active ? "#4F46E5" : "#64748B"} />
                      <span>{t.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="form-group">
              <label>Description (Optional)</label>
              <textarea
                rows={2}
                placeholder="What is this group for?"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div style={{ marginTop: "18px", borderTop: "1px solid #F1F5F9", paddingTop: "14px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                <label style={{ fontWeight: 600, margin: 0 }}>Invite Friends (Guest or Registered)</label>
                <button
                  type="button"
                  onClick={handleImportDeviceContacts}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    background: "#F0FDFA",
                    color: "#0D9488",
                    border: "1px solid #CCFBF1",
                    borderRadius: "8px",
                    padding: "5px 10px",
                    fontSize: "0.78rem",
                    cursor: "pointer",
                    fontWeight: 600
                  }}
                >
                  <Smartphone size={14} />
                  <span>Contacts</span>
                </button>
              </div>

              <p style={{ margin: "0 0 10px", fontSize: "0.78rem", color: "#64748B" }}>
                Add a friend's name (e.g. Chhotu) to generate their personal WhatsApp invite link immediately.
              </p>

              {contactNotice && (
                <div style={{ fontSize: "0.8rem", color: "#0D9488", background: "#F0FDFA", padding: "6px 10px", borderRadius: "8px", marginBottom: "10px" }}>
                  {contactNotice}
                </div>
              )}

              <div className="invite-inline-grid" style={{ display: "grid", gridTemplateColumns: "1.2fr 1.2fr 1fr auto", gap: "6px", alignItems: "center", marginBottom: "10px" }}>
                <div style={{ position: "relative" }}>
                  <User size={14} color="#94A3B8" style={{ position: "absolute", left: "10px", top: "11px" }} />
                  <input
                    type="text"
                    placeholder="Name (e.g. Chhotu)"
                    value={manualName}
                    onChange={(e) => setManualName(e.target.value)}
                    style={{ fontSize: "0.83rem", padding: "8px 10px 8px 30px" }}
                  />
                </div>
                <div style={{ position: "relative" }}>
                  <Mail size={14} color="#94A3B8" style={{ position: "absolute", left: "10px", top: "11px" }} />
                  <input
                    type="email"
                    placeholder="Email (opt.)"
                    value={manualEmail}
                    onChange={(e) => setManualEmail(e.target.value)}
                    style={{ fontSize: "0.83rem", padding: "8px 10px 8px 30px" }}
                  />
                </div>
                <div style={{ position: "relative" }}>
                  <Phone size={14} color="#94A3B8" style={{ position: "absolute", left: "10px", top: "11px" }} />
                  <input
                    type="tel"
                    placeholder="Phone (opt.)"
                    value={manualPhone}
                    onChange={(e) => setManualPhone(e.target.value)}
                    style={{ fontSize: "0.83rem", padding: "8px 10px 8px 30px" }}
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddManualContact}
                  className="primary-button"
                  style={{ padding: "8px 12px", minWidth: "auto", fontSize: "0.82rem" }}
                  title="Add friend to invitation list"
                >
                  <Plus size={16} />
                </button>
              </div>

              {contacts.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "8px" }}>
                  {contacts.map((c, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        background: "#F8FAFC",
                        border: "1px solid #E2E8F0",
                        padding: "5px 10px",
                        borderRadius: "20px",
                        fontSize: "0.8rem",
                        color: "#0F172A",
                      }}
                    >
                      <strong>{c.name}</strong>
                      {(c.phone || c.email) && (
                        <span style={{ color: "#64748B", fontSize: "0.74rem" }}>
                          ({c.phone || c.email})
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRemoveContact(idx)}
                        style={{ background: "none", border: "none", color: "#EF4444", padding: "2px", display: "inline-flex" }}
                        aria-label="Remove friend"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="modal-footer" style={{ padding: "14px 20px", borderTop: "1px solid #F1F5F9", display: "flex", gap: "10px", justifyContent: "flex-end" }}>
            <button type="button" className="secondary-button" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="primary-button" disabled={loading}>
              {loading ? "Creating..." : "Create Group"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
