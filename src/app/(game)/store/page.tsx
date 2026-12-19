"use client";

import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence } from "framer-motion";
import { Coins, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api, useApi } from "../../lib/api";
import { type Order, pay, prepareCheckout } from "../../lib/checkout";
import Success from "./success";
import { Header, Note, Section, Skeleton, num, useAction } from "../../ui/shell";

type Product = { title: string; amount_minor: number; product_id: string };
type Packs = { data: (Product & { coins: number })[] };
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;

export default function Store() {
  const packs = useApi<Packs>("/store/packs");
  const wallet = useApi<{ balance: number }>("/wallet");
  const client = useQueryClient();
  const action = useAction();
  const [buying, setBuying] = useState("");
  const [bought, setBought] = useState(0);

  useEffect(() => {
    prepareCheckout().catch(() => undefined);
    // Picks up a payment that finished after the app was closed.
    api<{ granted: number }>("POST", "/payments/reconcile", {})
      .then((result) => { if (result.granted) void client.invalidateQueries(); })
      .catch(() => undefined);
  }, [client]);

  const buy = async (productId: string) => {
    setBuying(productId);
    await action.run(async () => {
      const order = await api<Order>("POST", "/payments/order", { product_id: productId });
      const paid = await pay(order);
      if (!paid) {
        // Some UPI payments finish after the window closes, so ask the server once more.
        const late = await api<{ granted: number }>("POST", "/payments/reconcile", {});
        if (!late.granted) return "Payment not completed. Nothing was charged.";
        await client.invalidateQueries();
        return "Payment received and added to your wallet";
      }
      const result = await api<{ status: string; coins_granted: number }>("POST", "/payments/confirm", {
        order_id: paid.razorpay_order_id,
        payment_id: paid.razorpay_payment_id,
        signature: paid.razorpay_signature,
      });
      await client.invalidateQueries();
      if (result.status !== "verified") return "Payment received. Your purchase will appear in a moment.";
      setBought(result.coins_granted);
    });
    setBuying("");
  };

  const price = (product: Product) => (
    <button type="button" className="btn-gold min-w-[5.5rem] !px-4" disabled={Boolean(buying)} onClick={() => buy(product.product_id)}>
      {buying === product.product_id ? <Loader2 className="h-5 w-5 animate-spin" /> : rupees(product.amount_minor)}
    </button>
  );

  return (
    <>
      <Header title="Store" back="/" right={<span className="text-sm font-extrabold tabular-nums text-gold-2">{num(wallet.data?.balance ?? 0)} coins</span>} />
      <Note text={action.note || packs.error} />

      <Section title="Coin packs">
        {!packs.data && !packs.error && <Skeleton />}
        {packs.data?.data.map((pack, i) => (
          <div key={pack.product_id} className="panel flex items-center gap-4 p-4">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-b from-gold/30 to-gold/5 text-gold-2 ring-1 ring-gold/30">
              <Coins style={{ width: 24 + i * 4, height: 24 + i * 4 }} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-display text-xl font-extrabold tabular-nums">{num(pack.coins)}</p>
              <p className="text-xs text-sage">{pack.title}</p>
            </div>
            {price(pack)}
          </div>
        ))}
      </Section>

      <p className="mt-3 text-center text-[11px] text-sage/80">Payments are handled by Razorpay. Coins are for play only and cannot be withdrawn.</p>
      <AnimatePresence>{bought > 0 && <Success coins={bought} balance={wallet.data?.balance} onClose={() => setBought(0)} />}</AnimatePresence>
    </>
  );
}
