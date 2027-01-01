export type OrderStatus =
  | 'pending_payment'
  | 'paid_review'
  | 'processing'
  | 'completed'
  | 'cancelled';

export type AdminRole = 'superadmin' | 'admin';

export interface StarPackage {
  id: string;
  stars: number;
  customPriceRub?: number | null;
  label?: string;
  popular?: boolean;
  active: boolean;
}

export interface PaymentDetails {
  bankName: string;
  cardNumber: string;
  sbpPhone: string;
  recipientName: string;
  transferNoteHint: string;
  orderTtlMinutes: number;
}

export interface StoreSettings {
  storeName: string;
  supportUsername: string;
  pricePerStarRub: number;
  minCustomStars: number;
  maxCustomStars: number;
  packages: StarPackage[];
  paymentDetails: PaymentDetails;
  reviewsUrl?: string;
}

export interface ReviewRecord {
  id: string;
  author: string;
  rating: number;
  text: string;
  createdAt: string;
}

export interface OrderRecord {
  id: string;
  orderCode: string;
  clientId: string;
  stars: number;
  pricePerStarRub: number;
  totalRub: number;
  telegramUsername: string;
  buyerComment: string;
  status: OrderStatus;
  adminNote: string;
  createdAt: string;
  updatedAt: string;
  paidReportedAt: string | null;
  expiresAt: string;
  telegramNotified?: boolean;
}

export interface PublicStoreConfig {
  settings: StoreSettings;
  telegramBotEnabled: boolean;
}

export interface AdminStatusResponse {
  hasPassword: boolean;
  envLocked: boolean;
  telegramConfigured: boolean;
}

export const ORDER_STATUS_META: Record<
  OrderStatus,
  {
    label: string;
    shortLabel: string;
    description: string;
    textClass: string;
    bgClass: string;
    borderClass: string;
  }
> = {
  pending_payment: {
    label: 'Ожидает оплаты',
    shortLabel: 'Оплата',
    description: 'Переведите точную сумму и нажмите «Оплатил».',
    textClass: 'text-amber-200',
    bgClass: 'bg-amber-300/10',
    borderClass: 'border-amber-300/20',
  },
  paid_review: {
    label: 'Проверка оплаты',
    shortLabel: 'На проверке',
    description: 'Заявка отправлена. Обычно 5–15 минут.',
    textClass: 'text-sky-300',
    bgClass: 'bg-sky-400/10',
    borderClass: 'border-sky-400/25',
  },
  processing: {
    label: 'Отправляем звёзды',
    shortLabel: 'В работе',
    description: 'Оплата подтверждена. Идёт зачисление.',
    textClass: 'text-indigo-300',
    bgClass: 'bg-indigo-400/10',
    borderClass: 'border-indigo-400/25',
  },
  completed: {
    label: 'Выполнен',
    shortLabel: 'Выполнен',
    description: 'Звёзды доставлены.',
    textClass: 'text-emerald-300',
    bgClass: 'bg-emerald-400/10',
    borderClass: 'border-emerald-400/25',
  },
  cancelled: {
    label: 'Отменён',
    shortLabel: 'Отменён',
    description: 'Заказ отменён.',
    textClass: 'text-rose-300',
    bgClass: 'bg-rose-400/10',
    borderClass: 'border-rose-400/25',
  },
};
