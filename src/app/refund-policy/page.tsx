import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export const metadata = {
  title: "Cancellation & Refund Policy | WEFOOTBALLIN'",
  description: "Clear cutoff rules, automated Razorpay refunds, and rainout protections on WEFOOTBALLIN'.",
};

export default function RefundPolicyPage() {
  return (
    <main className="mx-auto max-w-4xl px-6 py-28 text-chalk">
      <Link
        href="/"
        className="mb-8 inline-flex items-center gap-2 rounded-full border border-line bg-turf px-4 py-2 text-xs font-medium text-chalk hover:border-volt hover:text-volt"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to Pitch
      </Link>
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-volt">Fair Play Refunds</p>
      <h1 className="mt-2 font-display text-display uppercase">Cancellation &amp; Refunds</h1>
      <p className="mt-3 text-sm text-mute">Transparent cutoff windows so last-minute flakes don&apos;t ruin a 14-player game.</p>

      <div className="mt-10 space-y-6 rounded-3xl border border-line bg-turf/60 p-6 text-sm leading-relaxed text-mute md:p-8">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-volt/30 bg-pitch p-5">
            <span className="font-mono text-xs uppercase text-volt">6+ Hours Before</span>
            <p className="mt-2 font-display text-3xl text-chalk">100% Refund</p>
            <p className="mt-1 text-xs">Full automatic refund back to original UPI/Card within 5–7 working days.</p>
          </div>
          <div className="rounded-2xl border border-line bg-pitch p-5">
            <span className="font-mono text-xs uppercase text-volt">2 to 6 Hours Before</span>
            <p className="mt-2 font-display text-3xl text-chalk">50% Refund</p>
            <p className="mt-1 text-xs">Or convert 100% into instant WEFOOTBALLIN&apos; Match Wallet credit.</p>
          </div>
          <div className="rounded-2xl border border-flare/35 bg-pitch p-5">
            <span className="font-mono text-xs uppercase text-flare">Under 2 Hours</span>
            <p className="mt-2 font-display text-3xl text-chalk">Spot Release</p>
            <p className="mt-1 text-xs">Slot is released to waitlist; no monetary refund once roster locks.</p>
          </div>
        </div>

        <section>
          <h2 className="font-display text-2xl uppercase text-chalk">Weather Rainouts &amp; Ops Cancellations</h2>
          <p className="mt-2">
            If a match is cancelled due to waterlogged turf, heavy rain, floodlight outage, or minimum turnout not being met, <strong>100% of your booking fee is refunded automatically</strong> to your original payment source within 5–7 business days via Razorpay, alongside immediate WhatsApp notification.
          </p>
        </section>
      </div>
    </main>
  );
}
