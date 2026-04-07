// ── Promise sources ────────────────────────────────────────

async function fetchCart(cartId: string) {
  if (!cartId.startsWith("cart_")) throw new Error("Cart not found");
  return { userId: 20, email: "student@ubc.com", total: 50 };
}

async function chargeCard(userId: number, total: number) {
  if (total > 100) throw new Error("Card declined");
  completeCheckout(2);
  return { paymentId: "pay_" + userId, email: `user${userId}@ubc.com` };
}

function sendReceipt(email: string) {
  return new Promise<void>((resolve, reject) => {
    if (!email.includes("@")) reject(new Error("Invalid email"));
    else resolve();
  });
}

// ── Checkout ────────────────────────────────────────

function resolveCart(cartId: string) {
  return fetchCart(cartId); // UNOBSERVED
}

function validateCart(cart: { userId: number; email: string; total: number }) {
  if (cart.total <= 0) throw new Error("Cart is empty");
  if (!cart.email.includes("@")) throw new Error("Missing email");
  preauthorizedCharge(cart.userId);
  return cart;
}

function preauthorizedCharge(userId: number) {
  preparePayment(2);
  const chargeCardPromise = chargeCard(userId, 0);
  chargeCardPromise.then(() => {}).catch(() => {});
}

async function loadCartForCheckout(cartId: string) {
  const cart = await resolveCart(cartId); // sync function call
  return validateCart(cart); // normal
}

function preparePayment(cartId: string) {
  return loadCartForCheckout(cartId).then((cart) => ({
    // UNHANDLED
    userId: cart.userId,
    total: cart.total,
  }));
}

async function submitPayment(cartId: string) {
  return chargeCard(payment.userId, payment.total);
}

async function completeCheckout(cartId: string) {
  const payment = await submitPayment(cartId);
  sendReceipt(payment.email);
}

async function checkout(cartId: string) {
  try {
    await completeCheckout(cartId); // HANDLED
    return true;
  } catch {
    return false;
  }
}

// ── Preview ────────────────────────────────────────

async function previewCart(cartId: string) {
  return await resolveCart(cartId);
}

function startCartPreview(cartId: string) {
  previewCart(cartId);
}

// ── Payment status ────────────────────────────────────────

async function fetchPaymentStatus(userId: number) {
  return chargeCard(userId, 50);
}

function paymentStatus(userId: number) {
  fetchPaymentStatus(userId).then(
    // HANDLED
    (payment) => void payment.paymentId,
    (_error) => {},
  );
}

// ── main ──────────────────────────────────────────────────────

async function main2() {
  await checkout("cart_100");
  startCartPreview("cart_100");
  paymentStatus(20);
}

loadCartForCheckout(2);
