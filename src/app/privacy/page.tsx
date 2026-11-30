import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export const metadata = {
  title: "Privacy Policy | WEFOOTBALLIN'",
  description: "How WEFOOTBALLIN' collects, secures, and uses player booking & WhatsApp match alert data.",
};

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-4xl px-6 py-28 text-chalk">
      <Link
        href="/"
        className="mb-8 inline-flex items-center gap-2 rounded-full border border-line bg-turf px-4 py-2 text-xs font-medium text-chalk hover:border-volt hover:text-volt"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to Pitch
      </Link>
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-volt">Data &amp; Privacy</p>
      <h1 className="mt-2 font-display text-display uppercase">Privacy Policy</h1>
      <p className="mt-3 text-sm text-mute">Last updated: November 2026</p>

      <div className="mt-10 space-y-6 rounded-3xl border border-line bg-turf/60 p-6 text-sm leading-relaxed text-mute md:p-8">
        <section>
          <h2 className="font-display text-2xl uppercase text-chalk">1. Information We Collect</h2>
          <p className="mt-2">
            When booking a match or registering a squad, we collect your name, WhatsApp phone number, preferred pitch position, and (for corporate tournament GST invoices) optional email and GSTIN. Card and UPI credentials are processed securely by Razorpay and are never stored on WEFOOTBALLIN&apos; servers.
          </p>
        </section>
        <section>
          <h2 className="font-display text-2xl uppercase text-chalk">2. Public Pitch Lineups</h2>
          <p className="mt-2">
            Public match rosters show only your display name (first name and initial), position, and team bib assignment. Phone numbers and contact details are strictly private and accessible only to authorized ops hosts for match coordination.
          </p>
        </section>
        <section>
          <h2 className="font-display text-2xl uppercase text-chalk">3. WhatsApp Notifications</h2>
          <p className="mt-2">
            WhatsApp messages are used to deliver QR Match Passes, venue GPS pins, waitlist slot alerts, and rainout updates. Reply <code className="text-volt">STOP</code> anytime or email <span className="text-chalk">ops@wefootballin.in</span> to opt out or request data deletion.
          </p>
        </section>
      </div>
    </main>
  );
}
