import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export const metadata = {
  title: "Terms & Pitch Code | WEFOOTBALLIN'",
  description: "Participation terms, liability, fair-play rules, and booking policy for WEFOOTBALLIN' Delhi NCR.",
};

export default function TermsPage() {
  return (
    <main className="mx-auto max-w-4xl px-6 py-28 text-chalk">
      <Link
        href="/"
        className="mb-8 inline-flex items-center gap-2 rounded-full border border-line bg-turf px-4 py-2 text-xs font-medium text-chalk hover:border-volt hover:text-volt"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to Pitch
      </Link>
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-volt">Legal &amp; Safety</p>
      <h1 className="mt-2 font-display text-display uppercase">Terms &amp; Conditions</h1>
      <p className="mt-3 text-sm text-mute">Last updated: November 2026 · Applicable across all Delhi NCR hubs</p>

      <div className="mt-10 space-y-6 rounded-3xl border border-line bg-turf/60 p-6 text-sm leading-relaxed text-mute md:p-8">
        <section>
          <h2 className="font-display text-2xl uppercase text-chalk">1. Match Eligibility &amp; Safety</h2>
          <p className="mt-2">
            All players booking pickup games or tournaments on WEFOOTBALLIN&apos; confirm they are physically fit for non-contact or light-contact turf football. Studs/metal spikes are strictly prohibited; turf trainers (TF) or AG boots only. Slide tackles and unsportsmanlike conduct result in immediate removal without refund.
          </p>
        </section>
        <section>
          <h2 className="font-display text-2xl uppercase text-chalk">2. Spot Reservation &amp; Pay at Turf</h2>
          <p className="mt-2">
            Online UPI/Card slots are confirmed only upon Razorpay payment verification. Players selecting Pay at Turf must check in with the match host 10 minutes prior to kickoff. Unannounced no-shows incur a strike; two strikes restrict Pay-at-Turf privileges.
          </p>
        </section>
        <section>
          <h2 className="font-display text-2xl uppercase text-chalk">3. Squad Balancing &amp; Punctuality</h2>
          <p className="mt-2">
            Hosts draft balanced Team Volt vs Team Chalk squads 10 minutes before kickoff. Arriving late may forfeit your preferred outfield/keeper rotation.
          </p>
        </section>
        <section>
          <h2 className="font-display text-2xl uppercase text-chalk">4. Pricing &amp; Taxes</h2>
          <p className="mt-2">
            All pickup slot fees displayed in INR (₹) are inclusive of turf rental, floodlights, bibs, and match balls. Corporate league invoices include applicable GST breakdowns when valid GSTIN details are provided.
          </p>
        </section>
      </div>
    </main>
  );
}
