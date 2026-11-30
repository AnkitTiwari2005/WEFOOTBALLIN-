function formatIcsUtc(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

/**
 * Generates an RFC-5545 calendar invite using real match kickoff UTC timestamps
 * and RFC-5545 compliant URI properties for clickable venue pins.
 */
export function buildMatchIcs(input: {
  ticketCode: string;
  gameTitle: string;
  format: string;
  venue: string;
  address?: string;
  position: string;
  spots: number;
  startsAtIso: string;
  durationMins: number;
  lat?: number;
  lng?: number;
}): string {
  const start = new Date(input.startsAtIso);
  const end = new Date(start.getTime() + input.durationMins * 60 * 1000);
  const rawMapUri =
    input.lat != null && input.lng != null ? `https://maps.google.com/?q=${input.lat},${input.lng}` : "";
  const safeDescMapUri =
    input.lat != null && input.lng != null ? `https://maps.google.com/?q=${input.lat}%2C${input.lng}` : "";

  const descriptionParts = [
    `Match Pass: ${input.ticketCode}`,
    `Position: ${input.position} | Spots: ${input.spots}`,
    `Arrive 10 mins pre-kickoff for bibs and squad draft.`,
    safeDescMapUri ? `Venue Pin: ${safeDescMapUri}` : "",
  ].filter(Boolean);

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//WEFOOTBALLIN//MatchPass//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${input.ticketCode}@wefootballin.in`,
    `DTSTAMP:${formatIcsUtc(new Date())}`,
    `DTSTART:${formatIcsUtc(start)}`,
    `DTEND:${formatIcsUtc(end)}`,
    `SUMMARY:${escapeIcsText(`WEFOOTBALLIN' - ${input.gameTitle} (${input.format})`)}`,
    `LOCATION:${escapeIcsText(input.address ? `${input.venue}, ${input.address}` : input.venue)}`,
    `DESCRIPTION:${escapeIcsText(descriptionParts.join("\n"))}`,
    ...(rawMapUri ? [`URL;VALUE=URI:${rawMapUri}`] : []),
    "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
  ];

  return lines.join("\r\n");
}
