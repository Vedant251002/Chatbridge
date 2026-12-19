// Display helper: "919898076543" -> "+91 98980 76543". Leaves other formats readable.
export function formatPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  if (digits.length >= 10 && digits.length <= 15) return `+${digits}`;
  return raw;
}
