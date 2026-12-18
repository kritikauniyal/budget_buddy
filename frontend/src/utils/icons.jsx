import React from "react";
import {
  Utensils,
  ShoppingBag,
  ShoppingCart,
  Car,
  Zap,
  Droplets,
  Wifi,
  Home,
  HeartPulse,
  Film,
  BookOpen,
  Plane,
  CreditCard,
  Briefcase,
  TrendingUp,
  Wallet,
  Users,
  Heart,
  Receipt,
  Repeat,
  Landmark,
  Banknote
} from "lucide-react";

/**
 * Maps category names to crisp Lucide React icons and consistent fintech tint colors.
 * Never relies on decorative emojis or AI illustrations.
 */
export function CategoryIcon({ name = "", size = 18 }) {
  const n = (name || "").toLowerCase();

  if (n.includes("food") || n.includes("dinner") || n.includes("lunch") || n.includes("meal")) {
    return <Utensils size={size} strokeWidth={2} />;
  }
  if (n.includes("grocer")) {
    return <ShoppingCart size={size} strokeWidth={2} />;
  }
  if (n.includes("shop")) {
    return <ShoppingBag size={size} strokeWidth={2} />;
  }
  if (n.includes("travel") || n.includes("flight") || n.includes("trip")) {
    return <Plane size={size} strokeWidth={2} />;
  }
  if (n.includes("transport") || n.includes("fuel") || n.includes("cab") || n.includes("auto")) {
    return <Car size={size} strokeWidth={2} />;
  }
  if (n.includes("electric") || n.includes("power") || n.includes("bill") || n.includes("util")) {
    return <Zap size={size} strokeWidth={2} />;
  }
  if (n.includes("water")) {
    return <Droplets size={size} strokeWidth={2} />;
  }
  if (n.includes("internet") || n.includes("wifi") || n.includes("broadband")) {
    return <Wifi size={size} strokeWidth={2} />;
  }
  if (n.includes("rent") || n.includes("house") || n.includes("flat")) {
    return <Home size={size} strokeWidth={2} />;
  }
  if (n.includes("medic") || n.includes("health") || n.includes("hospital")) {
    return <HeartPulse size={size} strokeWidth={2} />;
  }
  if (n.includes("entertain") || n.includes("movie") || n.includes("subscrip")) {
    return <Film size={size} strokeWidth={2} />;
  }
  if (n.includes("educat") || n.includes("book") || n.includes("tuition")) {
    return <BookOpen size={size} strokeWidth={2} />;
  }
  if (n.includes("salary") || n.includes("payroll")) {
    return <Banknote size={size} strokeWidth={2} />;
  }
  if (n.includes("freelanc") || n.includes("business") || n.includes("work")) {
    return <Briefcase size={size} strokeWidth={2} />;
  }
  if (n.includes("invest") || n.includes("stock") || n.includes("dividend")) {
    return <TrendingUp size={size} strokeWidth={2} />;
  }
  if (n.includes("bank")) {
    return <Landmark size={size} strokeWidth={2} />;
  }
  if (n.includes("recurr")) {
    return <Repeat size={size} strokeWidth={2} />;
  }
  return <Receipt size={size} strokeWidth={2} />;
}

/**
 * Maps group types to consistent Lucide icons and muted fintech surface tokens.
 */
export function getGroupVisuals(type = "") {
  const t = (type || "").toLowerCase();
  if (t.includes("room") || t.includes("hostel") || t.includes("flat")) {
    return { Icon: Home, bg: "#EEF2FF", color: "#4F46E5" };
  }
  if (t.includes("trip") || t.includes("travel") || t.includes("vacat")) {
    return { Icon: Plane, bg: "#CCFBF1", color: "#0D9488" };
  }
  if (t.includes("couple")) {
    return { Icon: Heart, bg: "#FFE4E6", color: "#E11D48" };
  }
  if (t.includes("family")) {
    return { Icon: Home, bg: "#E0F2FE", color: "#0284C7" };
  }
  if (t.includes("office") || t.includes("work")) {
    return { Icon: Briefcase, bg: "#F1F5F9", color: "#172554" };
  }
  return { Icon: Users, bg: "#EEF2FF", color: "#4F46E5" };
}

export function GroupTypeIcon({ type = "", size = 20 }) {
  const { Icon } = getGroupVisuals(type);
  return <Icon size={size} strokeWidth={2} />;
}

export function PaymentIcon({ method = "", size = 15 }) {
  const m = (method || "").toLowerCase();
  if (m.includes("cash")) return <Banknote size={size} strokeWidth={2} />;
  if (m.includes("bank")) return <Landmark size={size} strokeWidth={2} />;
  if (m.includes("wallet") || m.includes("upi")) return <Wallet size={size} strokeWidth={2} />;
  return <CreditCard size={size} strokeWidth={2} />;
}
