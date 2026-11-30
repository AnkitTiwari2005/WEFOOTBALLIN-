import Razorpay from "razorpay";
import { getEnv, isRazorpayConfigured } from "@/lib/env";
import { AppError } from "@/lib/server/errors";

let client: Razorpay | null = null;

export function getRazorpayClient(): Razorpay {
  if (!isRazorpayConfigured()) {
    throw new AppError("ERR_SERVICE_UNCONFIGURED", "Payment gateway is not configured yet.", 503);
  }
  if (!client) {
    const env = getEnv();
    client = new Razorpay({
      key_id: env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
      key_secret: env.RAZORPAY_KEY_SECRET,
    });
  }
  return client;
}

export async function createRazorpayMatchOrder(params: {
  amountInr: number;
  ticketCode: string;
  bookingId: string;
  gameId: string;
}) {
  const rzp = getRazorpayClient();
  const order = await rzp.orders.create({
    amount: params.amountInr * 100, // Razorpay expects integer paise
    currency: "INR",
    receipt: params.ticketCode,
    notes: {
      bookingId: params.bookingId,
      gameId: params.gameId,
      ticketCode: params.ticketCode,
    },
  });
  return order;
}

export async function issueRazorpayRefund(params: {
  paymentId: string;
  amountInr: number;
  reason: string;
  bookingId: string;
}) {
  const rzp = getRazorpayClient();
  const refund = await rzp.payments.refund(params.paymentId, {
    amount: params.amountInr * 100,
    speed: "normal",
    notes: {
      bookingId: params.bookingId,
      reason: params.reason,
    },
  });
  return refund;
}
