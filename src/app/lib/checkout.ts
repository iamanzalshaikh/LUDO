"use client";

import { Capacitor } from "@capacitor/core";

export type Order = { key_id: string; order_id: string; amount: number; currency: string; title: string };
export type Paid = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };

type WebOptions = Record<string, unknown>;
declare global {
  interface Window {
    Razorpay?: new (options: WebOptions) => { open: () => void };
  }
}

let script: Promise<void> | null = null;

/** Razorpay's web script, only for browsers. The Android app has the SDK built in. */
export function prepareCheckout() {
  if (Capacitor.isNativePlatform()) return Promise.resolve();
  script ??= new Promise<void>((resolve, reject) => {
    const tag = document.createElement("script");
    tag.src = "https://checkout.razorpay.com/v1/checkout.js";
    tag.onload = () => resolve();
    tag.onerror = () => {
      script = null;
      tag.remove();
      reject(new Error("Could not load the payment window. Check your connection."));
    };
    document.body.appendChild(tag);
  });
  return script;
}

/** Opens payment. Resolves with null when the player backs out or the payment fails. */
export async function pay(order: Order): Promise<Paid | null> {
  const options = { key: order.key_id, order_id: order.order_id, amount: String(order.amount), currency: order.currency, name: "Ludo Royale", description: order.title, theme: { color: "#0e3d2e" } };

  if (Capacitor.isNativePlatform()) {
    if (!Capacitor.isPluginAvailable("Checkout")) throw new Error("Please update the app to buy coins.");
    const { Checkout } = await import("capacitor-razorpay");
    try {
      const { response } = (await Checkout.open(options)) as { response: unknown };
      return (typeof response === "string" ? JSON.parse(response) : response) as Paid;
    } catch {
      return null;
    }
  }

  await prepareCheckout();
  return new Promise((resolve) => {
    new window.Razorpay!({ ...options, handler: resolve, modal: { ondismiss: () => resolve(null) } }).open();
  });
}
