import { HostDeskClient } from "@/components/host/HostDeskClient";

export const dynamic = "force-dynamic";

export default function HostPage({
  searchParams,
}: {
  searchParams: { code?: string; g?: string; s?: string };
}) {
  return (
    <HostDeskClient
      initialCode={searchParams.code}
      initialGameId={searchParams.g}
      initialSig={searchParams.s}
    />
  );
}
