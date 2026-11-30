"use client";

export interface RazorpaySuccessResponse {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

interface RazorpayWindow extends Window {
  Razorpay?: new (options: Record<string, unknown>) => {
    open: () => void;
    on: (event: string, cb: (res: { error?: { description?: string } }) => void) => void;
  };
}

let scriptLoadingPromise: Promise<void> | null = null;

export function loadRazorpayCheckoutScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("Browser required"));
  if ((window as RazorpayWindow).Razorpay) return Promise.resolve();
  if (scriptLoadingPromise) return scriptLoadingPromise;

  scriptLoadingPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptLoadingPromise = null;
      reject(new Error("Could not load Razorpay Checkout SDK. Check your connection."));
    };
    document.body.appendChild(script);
  });

  return scriptLoadingPromise;
}

export async function openRazorpayCheckoutModal(params: {
  keyId: string;
  orderId: string;
  amountInr: number;
  ticketCode: string;
  matchTitle: string;
  contactName: string;
  contactPhone: string;
}): Promise<RazorpaySuccessResponse> {
  await loadRazorpayCheckoutScript();
  const RazorpayCtor = (window as RazorpayWindow).Razorpay;
  if (!RazorpayCtor) throw new Error("Razorpay Checkout failed to initialize.");

  return new Promise((resolve, reject) => {
    let settled = false;
    const instance = new RazorpayCtor({
      key: params.keyId,
      amount: params.amountInr * 100,
      currency: "INR",
      name: "WEFOOTBALLIN'",
      description: `${params.matchTitle} (${params.ticketCode})`,
      order_id: params.orderId,
      prefill: {
        name: params.contactName,
        contact: params.contactPhone,
      },
      theme: {
        color: "#C6FF3D",
        backdrop_color: "#080b09",
      },
      handler: (response: RazorpaySuccessResponse) => {
        settled = true;
        resolve(response);
      },
      modal: {
        ondismiss: () => {
          if (!settled) {
            reject(new Error("Checkout dismissed. Your spot hold expires automatically if unpaid."));
          }
        },
      },
    });

    instance.on("payment.failed", (resp) => {
      if (!settled) {
        settled = true;
        reject(new Error(resp?.error?.description ?? "Payment failed at bank/UPI. Please try again."));
      }
    });

    instance.open();
  });
}
