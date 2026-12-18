import React, { useState, useEffect, useCallback } from "react";
import {
  X,
  UserPlus,
  Copy,
  Check,
  MessageSquare,
  Trash2,
  Search,
  Users,
  Clock,
  User,
  Phone,
  Mail,
  Send
} from "lucide-react";
import api from "../../services/api";
import { confirmDelete, showSuccess, showError } from "../../utils/swal";

export default function InviteMembersModal({ group, currentUser, onClose, onMembersInvited }) {
  const [activeTab, setActiveTab] = useState("guest"); // 'guest' | 'registered' | 'pending'

  // Targeted Guest Invite State (creates user with is_guest=1 + unique link)
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [createdGuestInvite, setCreatedGuestInvite] = useState(null);

  // Real registered eligible friends from DB
  const [eligibleFriends, setEligibleFriends] = useState([]);
  const [loadingFriends, setLoadingFriends] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [invitingFriendId, setInvitingFriendId] = useState(null);

  // Database invitations
  const [existingInvites, setExistingInvites] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copiedToken, setCopiedToken] = useState(null);

  const loadEligibleFriends = useCallback(async (query = "") => {
    if (!group?.id) return;
    setLoadingFriends(true);
    try {
      const data = await api.getEligibleFriendsToInvite(group.id, query);
      setEligibleFriends(data || []);
    } catch (err) {
      console.warn("Could not load eligible friends:", err);
      setEligibleFriends([]);
    } finally {
      setLoadingFriends(false);
    }
  }, [group?.id]);

  const loadExistingInvites = useCallback(async () => {
    if (!group?.id) return;
    try {
      const data = await api.getGroupInvitations(group.id);
      setExistingInvites(data || []);
    } catch (err) {
      console.warn("Could not load invitations:", err);
    }
  }, [group?.id]);

  useEffect(() => {
    if (group?.id) {
      loadEligibleFriends("");
      loadExistingInvites();
    }
  }, [group?.id, loadEligibleFriends, loadExistingInvites]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadEligibleFriends(searchQuery);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery, loadEligibleFriends]);

  const formatShareUrl = (token) => {
    if (!token) return "";
    return `${window.location.origin}/invite/${token}`;
  };

  const getWhatsAppShareUrl = (token, phoneVal = "", inviteeName = "") => {
    const cleanPhone = phoneVal ? phoneVal.replace(/[^0-9]/g, "") : "";
    const link = formatShareUrl(token);
    const inviter = currentUser?.full_name || "A friend";
    const greeting = inviteeName ? `Hi ${inviteeName}! ` : "Hey! ";
    const msg = `${greeting}${inviter} invited you to join "${group.name}" on Budget Buddy to view expenses and split balances.\n\nOpen invitation:\n${link}`;
    return cleanPhone
      ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
  };

  const handleCopyLink = (token) => {
    const url = formatShareUrl(token);
    navigator.clipboard.writeText(url);
    setCopiedToken(token);
    setNotice("Invitation link copied to clipboard!");
    setTimeout(() => {
      setCopiedToken(null);
      setNotice("");
    }, 2500);
  };

  // Invite friend as Guest (creates/identifies user with is_guest=1 + unique link)
  const handleInviteFriendSubmit = async (e) => {
    e.preventDefault();
    if (!guestName.trim() && !guestPhone.trim() && !guestEmail.trim()) {
      setError("Please enter your friend's name.");
      return;
    }

    setLoading(true);
    setError("");
    setNotice("");
    try {
      const res = await api.inviteGroupMembers(group.id, {
        contacts: [
          {
            name: guestName.trim(),
            phone: guestPhone.trim() || null,
            email: guestEmail.trim() || null,
          },
        ],
      });

      if (res && res.length > 0) {
        setCreatedGuestInvite(res[0]);
        setNotice(`Invitation created for ${res[0].invitee_name}! Share the link via WhatsApp below.`);
      } else {
        setNotice("This user is already an active member of this group.");
      }

      setGuestName("");
      setGuestPhone("");
      setGuestEmail("");
      await loadExistingInvites();
      if (onMembersInvited) onMembersInvited();
    } catch (err) {
      setError(err.message || "Failed to create invitation.");
    } finally {
      setLoading(false);
    }
  };

  const handleInviteRegisteredFriend = async (friend) => {
    setInvitingFriendId(friend.id);
    setError("");
    setNotice("");
    try {
      await api.inviteGroupMembers(group.id, {
        contacts: [
          {
            name: friend.full_name,
            email: friend.email,
            phone: friend.phone || null,
          },
        ],
      });

      setEligibleFriends((prev) => prev.filter((f) => f.id !== friend.id));
      setNotice(`Invitation sent to ${friend.full_name}!`);
      await loadExistingInvites();
      if (onMembersInvited) onMembersInvited();
    } catch (err) {
      setError(err.message || `Failed to invite ${friend.full_name}.`);
    } finally {
      setInvitingFriendId(null);
    }
  };

  const handleRevokeInvite = async (invitationId) => {
    const isConfirmed = await confirmDelete({
      title: "Cancel Invitation?",
      text: "This invitation link will be invalidated immediately.",
      confirmButtonText: "Yes, cancel it"
    });
    if (!isConfirmed) return;

    try {
      await api.cancelInvitation(invitationId);
      await loadExistingInvites();
      showSuccess("Invitation cancelled successfully!");
      loadEligibleFriends(searchQuery);
    } catch (err) {
      showError("Could not cancel invitation", err.message);
    }
  };

  const getStatusBadgeStyle = (statusVal) => {
    if (statusVal === "accepted") return { bg: "#DCFCE7", color: "#15803D" };
    if (statusVal === "declined" || statusVal === "rejected") return { bg: "#FEE2E2", color: "#B91C1C" };
    if (statusVal === "cancelled" || statusVal === "expired") return { bg: "#F1F5F9", color: "#64748B" };
    return { bg: "#FEF3C7", color: "#B45309" };
  };

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card" style={{ maxWidth: "580px" }}>
        <div className="modal-header" style={{ padding: "18px 20px 14px", borderBottom: "1px solid #F1F5F9" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <div
              style={{
                width: "40px",
                height: "40px",
                borderRadius: "10px",
                background: "#EEF2FF",
                color: "#4F46E5",
                display: "grid",
                placeItems: "center",
                flexShrink: 0
              }}
            >
              <UserPlus size={20} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700, color: "#0F172A" }}>
                Invite to "{group.name}"
              </h3>
              <p style={{ margin: "2px 0 0", fontSize: "0.8rem", color: "#64748B" }}>
                Invite a guest via WhatsApp link or select a registered user
              </p>
            </div>
          </div>
          <button className="modal-close-btn" type="button" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {error && (
          <div className="auth-alert error" style={{ margin: "12px 20px 0", fontSize: "0.84rem" }}>
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div
            style={{
              margin: "12px 20px 0",
              fontSize: "0.84rem",
              color: "#0F766E",
              background: "#F0FDF4",
              padding: "10px 14px",
              borderRadius: "10px",
              border: "1px solid #BBF7D0",
              display: "flex",
              alignItems: "center",
              gap: "8px"
            }}
          >
            <Check size={16} color="#16A34A" />
            <span>{notice}</span>
          </div>
        )}

        {/* Tab Navigation */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1.2fr 1.1fr 1fr",
            padding: "12px 20px 0",
            gap: "6px"
          }}
        >
          <button
            type="button"
            onClick={() => setActiveTab("guest")}
            style={{
              padding: "8px 10px",
              borderRadius: "10px",
              border: "none",
              fontSize: "0.8rem",
              fontWeight: 600,
              cursor: "pointer",
              background: activeTab === "guest" ? "#172554" : "#F1F5F9",
              color: activeTab === "guest" ? "#FFFFFF" : "#64748B",
            }}
          >
            Invite Guest
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("registered")}
            style={{
              padding: "8px 10px",
              borderRadius: "10px",
              border: "none",
              fontSize: "0.8rem",
              fontWeight: 600,
              cursor: "pointer",
              background: activeTab === "registered" ? "#4F46E5" : "#F1F5F9",
              color: activeTab === "registered" ? "#FFFFFF" : "#64748B",
            }}
          >
            Registered
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("pending")}
            style={{
              padding: "8px 10px",
              borderRadius: "10px",
              border: "none",
              fontSize: "0.8rem",
              fontWeight: 600,
              cursor: "pointer",
              background: activeTab === "pending" ? "#0D9488" : "#F1F5F9",
              color: activeTab === "pending" ? "#FFFFFF" : "#64748B",
            }}
          >
            Status ({existingInvites.length})
          </button>
        </div>

        <div className="modal-body" style={{ maxHeight: "60vh", overflowY: "auto", padding: "16px 20px" }}>
          {/* TAB 1: INVITE GUEST FRIEND & WHATSAPP LINK */}
          {activeTab === "guest" && (
            <div>
              <form onSubmit={handleInviteFriendSubmit} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                <div>
                  <label style={{ fontSize: "0.78rem", fontWeight: 600, color: "#334155", display: "block", marginBottom: "4px" }}>
                    Friend Name *
                  </label>
                  <div style={{ position: "relative" }}>
                    <User size={15} color="#94A3B8" style={{ position: "absolute", left: "12px", top: "12px" }} />
                    <input
                      type="text"
                      required
                      placeholder="e.g. Chhotu"
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      style={{ width: "100%", padding: "10px 12px 10px 36px", borderRadius: "10px", border: "1px solid #CBD5E1", fontSize: "0.88rem" }}
                    />
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                  <div>
                    <label style={{ fontSize: "0.78rem", fontWeight: 600, color: "#334155", display: "block", marginBottom: "4px" }}>
                      WhatsApp / Phone (Optional)
                    </label>
                    <div style={{ position: "relative" }}>
                      <Phone size={15} color="#94A3B8" style={{ position: "absolute", left: "12px", top: "12px" }} />
                      <input
                        type="tel"
                        placeholder="+91 9876543210"
                        value={guestPhone}
                        onChange={(e) => setGuestPhone(e.target.value)}
                        style={{ width: "100%", padding: "10px 12px 10px 36px", borderRadius: "10px", border: "1px solid #CBD5E1", fontSize: "0.86rem" }}
                      />
                    </div>
                  </div>
                  <div>
                    <label style={{ fontSize: "0.78rem", fontWeight: 600, color: "#334155", display: "block", marginBottom: "4px" }}>
                      Email (Optional)
                    </label>
                    <div style={{ position: "relative" }}>
                      <Mail size={15} color="#94A3B8" style={{ position: "absolute", left: "12px", top: "12px" }} />
                      <input
                        type="email"
                        placeholder="friend@example.com"
                        value={guestEmail}
                        onChange={(e) => setGuestEmail(e.target.value)}
                        style={{ width: "100%", padding: "10px 12px 10px 36px", borderRadius: "10px", border: "1px solid #CBD5E1", fontSize: "0.86rem" }}
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  className="primary-button"
                  disabled={loading}
                  style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "8px" }}
                >
                  <Send size={16} />
                  <span>{loading ? "Generating Link..." : "Create Guest Invitation Link"}</span>
                </button>
              </form>

              {createdGuestInvite && (
                <div
                  style={{
                    marginTop: "16px",
                    background: "#F0FDFA",
                    border: "1px solid #99F6E4",
                    borderRadius: "14px",
                    padding: "14px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
                    <strong style={{ fontSize: "0.9rem", color: "#0F172A" }}>
                      Share Link for {createdGuestInvite.invitee_name}
                    </strong>
                    <span style={{ fontSize: "0.72rem", fontWeight: 700, padding: "2px 8px", borderRadius: "10px", background: "#CCFBF1", color: "#0F766E" }}>
                      Guest Invite
                    </span>
                  </div>

                  <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                    <input
                      type="text"
                      readOnly
                      value={formatShareUrl(createdGuestInvite.token)}
                      style={{
                        flex: "1 1 200px",
                        fontSize: "0.8rem",
                        padding: "8px 10px",
                        background: "#FFFFFF",
                        border: "1px solid #CBD5E1",
                        borderRadius: "8px",
                        color: "#334155"
                      }}
                    />

                    <button
                      type="button"
                      onClick={() => handleCopyLink(createdGuestInvite.token)}
                      className="secondary-button"
                      style={{ padding: "8px 12px", fontSize: "0.8rem", display: "inline-flex", alignItems: "center", gap: "5px" }}
                    >
                      {copiedToken === createdGuestInvite.token ? <Check size={14} color="#16A34A" /> : <Copy size={14} />}
                      <span>{copiedToken === createdGuestInvite.token ? "Copied" : "Copy"}</span>
                    </button>

                    <a
                      href={getWhatsAppShareUrl(createdGuestInvite.token, createdGuestInvite.invitee_phone, createdGuestInvite.invitee_name)}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        background: "#16A34A",
                        color: "#FFFFFF",
                        padding: "8px 14px",
                        borderRadius: "8px",
                        fontSize: "0.82rem",
                        fontWeight: 600,
                        textDecoration: "none"
                      }}
                    >
                      <MessageSquare size={15} />
                      <span>Send via WhatsApp</span>
                    </a>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: REAL REGISTERED USERS FROM DB */}
          {activeTab === "registered" && (
            <div>
              <div style={{ position: "relative", marginBottom: "14px" }}>
                <Search size={16} color="#94A3B8" style={{ position: "absolute", left: "12px", top: "12px" }} />
                <input
                  type="text"
                  placeholder="Search registered users by name, email or phone..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "10px 12px 10px 38px",
                    borderRadius: "10px",
                    border: "1px solid #CBD5E1",
                    fontSize: "0.86rem",
                    outline: "none"
                  }}
                />
              </div>

              {loadingFriends ? (
                <div style={{ padding: "30px 0", textAlign: "center", color: "#64748B", fontSize: "0.86rem" }}>
                  Searching registered users...
                </div>
              ) : eligibleFriends.length > 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  {eligibleFriends.map((friend) => (
                    <div
                      key={friend.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        padding: "10px 14px",
                        borderRadius: "12px",
                        background: "#F8FAFC",
                        border: "1px solid #E2E8F0",
                        gap: "12px"
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                        <div
                          style={{
                            width: "36px",
                            height: "36px",
                            borderRadius: "50%",
                            background: "#172554",
                            color: "#FFFFFF",
                            display: "grid",
                            placeItems: "center",
                            fontWeight: 700,
                            fontSize: "0.84rem",
                            flexShrink: 0
                          }}
                        >
                          {friend.initials || "U"}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <strong style={{ display: "block", fontSize: "0.88rem", color: "#0F172A" }}>
                            {friend.full_name}
                          </strong>
                          <span style={{ fontSize: "0.76rem", color: "#64748B", display: "block" }}>
                            {friend.email} {friend.phone ? `• ${friend.phone}` : ""}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleInviteRegisteredFriend(friend)}
                        disabled={invitingFriendId === friend.id}
                        className="primary-button"
                        style={{
                          padding: "7px 14px",
                          fontSize: "0.8rem",
                          borderRadius: "8px",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "6px",
                          flexShrink: 0
                        }}
                      >
                        <UserPlus size={14} />
                        <span>{invitingFriendId === friend.id ? "Inviting..." : "Invite"}</span>
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div
                  style={{
                    padding: "28px 16px",
                    textAlign: "center",
                    background: "#F8FAFC",
                    borderRadius: "14px",
                    border: "1px dashed #CBD5E1",
                  }}
                >
                  <Users size={28} color="#4F46E5" style={{ margin: "0 auto 10px", opacity: 0.8 }} />
                  <h4 style={{ margin: "0 0 6px", fontSize: "0.94rem", color: "#0F172A", fontWeight: 700 }}>
                    No eligible registered users found
                  </h4>
                  <p style={{ margin: "0 0 14px", fontSize: "0.82rem", color: "#64748B" }}>
                    Invite anyone directly using the Guest Invite tab and share their link on WhatsApp.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("guest")}
                    className="primary-button"
                    style={{ padding: "8px 16px", fontSize: "0.82rem" }}
                  >
                    Invite as Guest
                  </button>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: INVITATIONS STATUS TRACKING */}
          {activeTab === "pending" && (
            <div>
              {existingInvites.length > 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  {existingInvites.map((inv) => {
                    const waUrl = getWhatsAppShareUrl(inv.token, inv.invitee_phone, inv.invitee_name);
                    const badgeStyle = getStatusBadgeStyle(inv.status);
                    return (
                      <div
                        key={inv.id}
                        style={{
                          padding: "12px 14px",
                          borderRadius: "12px",
                          background: "#F8FAFC",
                          border: "1px solid #E2E8F0",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          flexWrap: "wrap",
                          gap: "10px"
                        }}
                      >
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                            <strong style={{ fontSize: "0.88rem", color: "#0F172A" }}>
                              {inv.invitee_name || inv.invitee_email || inv.invitee_phone || "Invited Friend"}
                            </strong>
                            <span
                              style={{
                                padding: "2px 8px",
                                borderRadius: "10px",
                                fontSize: "0.7rem",
                                fontWeight: 700,
                                textTransform: "capitalize",
                                background: badgeStyle.bg,
                                color: badgeStyle.color
                              }}
                            >
                              {inv.status}
                            </span>
                            <span
                              style={{
                                padding: "2px 7px",
                                borderRadius: "10px",
                                fontSize: "0.68rem",
                                fontWeight: 600,
                                background: inv.is_guest ? "#EEF2FF" : "#F0FDFA",
                                color: inv.is_guest ? "#4F46E5" : "#0D9488"
                              }}
                            >
                              {inv.is_guest ? "Guest" : "Registered"}
                            </span>
                          </div>
                          <span style={{ fontSize: "0.75rem", color: "#64748B", display: "block", marginTop: "3px" }}>
                            Membership: <strong>{inv.membership_status === "active" ? "Active Member" : inv.membership_status === "declined" ? "Declined" : "Not Joined"}</strong> • Sent {inv.created_at}
                          </span>
                        </div>

                        {inv.status === "pending" && (
                          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                            <button
                              type="button"
                              onClick={() => handleCopyLink(inv.token)}
                              className="secondary-button"
                              style={{ padding: "5px 9px", fontSize: "0.74rem", display: "inline-flex", alignItems: "center", gap: "4px" }}
                            >
                              {copiedToken === inv.token ? <Check size={12} color="#16A34A" /> : <Copy size={12} />}
                              <span>{copiedToken === inv.token ? "Copied" : "Copy"}</span>
                            </button>
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noreferrer"
                              style={{
                                padding: "6px 10px",
                                borderRadius: "6px",
                                background: "#16A34A",
                                color: "#FFFFFF",
                                fontSize: "0.74rem",
                                fontWeight: 600,
                                textDecoration: "none",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "4px"
                              }}
                            >
                              <MessageSquare size={12} />
                              <span>WhatsApp</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => handleRevokeInvite(inv.id)}
                              style={{ background: "none", border: "none", color: "#EF4444", cursor: "pointer", padding: "5px" }}
                              title="Cancel Invitation"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div style={{ padding: "30px 0", textAlign: "center", color: "#64748B", fontSize: "0.86rem" }}>
                  <Clock size={26} style={{ margin: "0 auto 8px", opacity: 0.5 }} />
                  <div>No invitations sent for this group yet.</div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="modal-footer" style={{ padding: "12px 20px", borderTop: "1px solid #F1F5F9" }}>
          <button type="button" className="secondary-button" onClick={onClose} style={{ width: "100%" }}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
