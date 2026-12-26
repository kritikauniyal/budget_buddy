import { BookOpen, Briefcase, Bus, Clapperboard, Droplet, Ellipsis, HeartPulse, House, Plane, ReceiptIndianRupee, ShoppingBag, ShoppingCart, Tag, Utensils, Wifi, Zap, type LucideIcon } from 'lucide-react';
import type { PaymentMethod } from './types';

export const CATEGORY_STYLE: Record<string, { color: string; icon: LucideIcon }> = {
  Food: { color: '#B8480F', icon: Utensils }, Groceries: { color: '#3B7A1E', icon: ShoppingCart }, Transport: { color: '#0F766E', icon: Bus },
  Shopping: { color: '#B3195F', icon: ShoppingBag }, Bills: { color: '#4B5B73', icon: ReceiptIndianRupee }, Rent: { color: '#6547BF', icon: House },
  Electricity: { color: '#8F6200', icon: Zap }, Water: { color: '#0E7490', icon: Droplet }, Internet: { color: '#0369A1', icon: Wifi },
  Fun: { color: '#8527B8', icon: Clapperboard }, Travel: { color: '#1D55D0', icon: Plane }, Health: { color: '#B4232B', icon: HeartPulse },
  Education: { color: '#4A43C9', icon: BookOpen }, Other: { color: '#5B5F66', icon: Ellipsis },
};
export const styleFor = (name: string, color?: string) => CATEGORY_STYLE[name] ?? { color: color ?? '#0B6B61', icon: color ? Tag : Briefcase };
export const INCOME_SOURCES = ['Salary', 'Freelance', 'Business', 'Bonus', 'Investments', 'Rental', 'Gift', 'Refund', 'Other'];
export const METHODS: PaymentMethod[] = ['UPI', 'Cash', 'Bank Transfer', 'Debit Card', 'Credit Card', 'Other'];
