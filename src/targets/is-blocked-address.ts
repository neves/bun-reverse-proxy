import { BlockList, isIP } from "node:net";

// BlockList applies IPv4 rules to IPv4-mapped IPv6 addresses in either notation.
const blocked = new BlockList();
blocked.addSubnet("0.0.0.0", 8);
blocked.addSubnet("10.0.0.0", 8);
blocked.addSubnet("100.64.0.0", 10);
blocked.addSubnet("127.0.0.0", 8);
blocked.addSubnet("169.254.0.0", 16);
blocked.addSubnet("172.16.0.0", 12);
blocked.addSubnet("192.168.0.0", 16);
blocked.addSubnet("198.18.0.0", 15);
blocked.addSubnet("224.0.0.0", 3);
blocked.addAddress("::", "ipv6");
blocked.addAddress("::1", "ipv6");
blocked.addSubnet("fc00::", 7, "ipv6");
blocked.addSubnet("fe80::", 10, "ipv6");
blocked.addSubnet("ff00::", 8, "ipv6");

export function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  return !family || blocked.check(address, family === 4 ? "ipv4" : "ipv6");
}
