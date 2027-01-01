# StarWish Firestore Security Specification

## 1. Data Invariants
- `/settings/store` holds public storefront prices, packages, bank details, and support contact. Only verified `superadmin` can edit bank details, `supportUsername`, or `storeName`. Verified `admin` can edit pricing fields only.
- `/admins/{uid}` maps Firebase Auth UIDs to `superadmin` or `admin`. Bootstrapped `superadmin` is `l.zoroglyan@gmail.com` (`email_verified == true`). Only `superadmin` can create, update, list, or delete admin docs.
- `/orders/{orderId}` stores Telegram Stars purchase orders. Every write validates strict keys (`hasAll` + `hasOnly`), field types, size limits, regex patterns, and server timestamps (`request.time`). Buyers cannot list or read other buyers' orders or modify admin-only fields (`adminNote`, `totalRub`, `status` beyond `pending_payment -> paid_review`).
- Terminal states (`completed`, `cancelled`) cannot be modified by non-admins.
- `test/connection` allows read-only startup connectivity probe.

## 2. The "Dirty Dozen" Attack Payloads
1. Shadow field `isVerified: true` injected on order create.
2. Unverified admin email (`email_verified: false`) attempting to read `/orders`.
3. Non-admin attempting `list` on `/orders`.
4. Regular `admin` attempting to modify `paymentDetails` on `/settings/store`.
5. Poisoned 1.5KB string used as `orderId`.
6. Invalid `orderCode` (e.g. `FAKE-1`) on order create.
7. Invalid `telegramUsername` containing scripts or spaces.
8. Client-spoofed `createdAt` timestamp instead of `request.time`.
9. Order created directly with `status: 'completed'`.
10. Buyer attempting to update `totalRub` or `adminNote` on update.
11. Self-assignment of `role: 'superadmin'` on `/admins/{uid}`.
12. Unbounded `packages` array (> 20 items) on `/settings/store`.
