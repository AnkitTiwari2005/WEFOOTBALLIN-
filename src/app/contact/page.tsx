import Link from "next/link";
import { ArrowLeft, Mail, MapPin, MessageCircle } from "lucide-react";

export const metadata = {
  title: "Contact & Operations Desk | WEFOOTBALLIN'",
  description: "Reach WEFOOTBALLIN' Delhi NCR match operations, turf partners, and support.",
};

export default function ContactPage() {
  return (
    <main className="mx-auto max-w-4xl px-6 py-28 text-chalk">
      <Link
        href="/"
        className="mb-8 inline-flex items-center gap-2 rounded-full border border-line bg-turf px-4 py-2 text-xs font-medium text-chalk hover:border-volt hover:text-volt"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to Pitch
      </Link>
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-volt">Matchday Support</p>
      <h1 className="mt-2 font-display text-display uppercase">Contact Us</h1>
      <p className="mt-3 text-sm text-mute">
        Need help with a booking, private turf split, corporate tournament GST invoice, or turf partnership?
      </p>

      <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-3">
        <div className="rounded-3xl border border-line bg-turf/70 p-6">
          <Mail className="h-5 w-5 text-volt" />
          <h2 className="mt-4 font-display text-xl uppercase text-chalk">Operations Email</h2>
          <p className="mt-1 text-sm text-chalk">ops@wefootballin.in</p>
          <p className="mt-1 text-xs text-mute">Billing, GST &amp; partnerships · Replies under 24h</p>
        </div>

        <div className="rounded-3xl border border-line bg-turf/70 p-6">
          <MessageCircle className="h-5 w-5 text-volt" />
          <h2 className="mt-4 font-display text-xl uppercase text-chalk">Live Matchday Desk</h2>
          <p className="mt-1 text-sm text-chalk">6:00 AM — 11:30 PM IST Daily</p>
          <p className="mt-1 text-xs text-mute">Automated WhatsApp turf pins &amp; rain alerts</p>
        </div>

        <div className="rounded-3xl border border-line bg-turf/70 p-6">
          <MapPin className="h-5 w-5 text-volt" />
          <h2 className="mt-4 font-display text-xl uppercase text-chalk">Operating Region</h2>
          <p className="mt-1 text-sm text-chalk">New Delhi · Gurugram · Noida</p>
          <p className="mt-1 text-xs text-mute">Saket District Centre, New Delhi 110017, India</p>
        </div>
      </div>
    </main>
  );
}
