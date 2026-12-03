import dns from "node:dns/promises";
import net from "node:net";

export function isPublicIp(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) {
    const [a, b] = address.split(".").map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 0 || b === 88)) ||
      (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19 || b === 51)) || (a === 203 && b === 0));
  }
  if (family === 6) {
    const lower = address.toLowerCase().split("%")[0];
    if (lower.startsWith("::ffff:")) return isPublicIp(lower.slice(7));
    const halves = lower.split("::");
    const left = halves[0] ? halves[0].split(":") : [];
    const right = halves.length > 1 && halves[1] ? halves[1].split(":") : [];
    const groups = halves.length === 1 ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
    if (groups.length !== 8 || groups.some((group) => group.length > 4)) return false;
    const words = groups.map((group) => Number.parseInt(group || "0", 16));
    if (words.slice(0, 5).every((word) => word === 0) && words[5] === 0xffff) {
      return isPublicIp(`${words[6] >> 8}.${words[6] & 255}.${words[7] >> 8}.${words[7] & 255}`);
    }
    const first = words[0];
    if (first < 0x2000 || first > 0x3fff) return false;
    if (words[0] === 0x2001 && (words[1] === 0xdb8 || words[1] === 0 || (words[1] & 0xffe0) === 0x20)) return false;
    if (words[0] === 0x2002) return false;
    return true;
  }
  return false;
}

export async function lookupPublicAddresses(hostname: string, timeoutMs = 3_000): Promise<Array<{ address: string; family: number }>> {
  const records = await Promise.race([
    dns.lookup(hostname, { all: true, verbatim: true }),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error("DNS lookup timed out")), timeoutMs)),
  ]);
  if (!records.length || records.some((record) => !isPublicIp(record.address))) throw new Error("Hostname resolves to an unsafe or unavailable IP address");
  return records;
}
