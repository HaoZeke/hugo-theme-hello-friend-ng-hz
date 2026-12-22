// Which addresses a script may contact when other people chose them. A link, a redirect or a name in
// the DNS can lead to the machine that the script runs on, or to others in its network.

import type { LookupAddress } from "node:dns";
import { BlockList, isIP, isIPv6 } from "node:net";

export type Addresses = [LookupAddress, ...LookupAddress[]];
export type Lookup = (host: string, options: { all: true }) => Promise<LookupAddress[]>;

/** Names that mean something else on every machine or in every network, and names without a name. */
const LOCAL_NAME = /^\.*$|(?:^|\.)(?:localhost|local|internal|arpa)\.*$/;

// A range of IPv4 also has the IPv6 form of its addresses, such as ::ffff:10.0.0.1.
const INTERNET = rangesOf("0.0.0.0/0", "2000::/3");
const SPECIAL = rangesOf(
  "0.0.0.0/8", // this network
  "10.0.0.0/8", // private
  "100.64.0.0/10", // shared by the customers of a provider
  "127.0.0.0/8", // this machine
  "169.254.0.0/16", // link-local, and the metadata of cloud machines
  "172.16.0.0/12", // private
  "192.0.0.0/24", // protocols
  "192.0.2.0/24", // documentation
  "192.88.99.0/24", // relays for 6to4
  "192.168.0.0/16", // private
  "198.18.0.0/15", // benchmarks
  "198.51.100.0/24", // documentation
  "203.0.113.0/24", // documentation
  "224.0.0.0/3", // multicast and reserved
  "2001::/32", // Teredo
  "2001:2::/48", // benchmarks
  "2001:10::/28", // ORCHID
  "2001:20::/28", // ORCHIDv2
  "2001:db8::/32", // documentation
  "2002::/16", // 6to4
  "3fff::/20", // documentation
);

function rangesOf(...ranges: string[]): BlockList {
  const list = new BlockList();
  for (const range of ranges) {
    const [start = "", prefix] = range.split("/");
    list.addSubnet(start, Number(prefix), isIPv6(start) ? "ipv6" : "ipv4");
  }
  return list;
}

export function isPublicIp(address: string): boolean {
  // The part behind a % names a network interface of this machine.
  if (address.includes("%")) return false;
  const type = isIPv6(address) ? "ipv6" : "ipv4";
  return INTERNET.check(address, type) && !SPECIAL.check(address, type);
}

/** Reads the address of a page and looks up its host. Throws unless both are on the public internet. */
export async function publicAddress(address: string, lookup: Lookup): Promise<{ url: URL; addresses: Addresses }> {
  const url = new URL(address);
  if (!/^https?:$/.test(url.protocol)) throw blocked(`Unsupported scheme: ${url.protocol}`);
  if (url.username || url.password) throw blocked("URLs with credentials are not allowed");
  if (!["", "80", "443"].includes(url.port)) throw blocked(`Blocked non-standard port: ${url.port}`);

  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (LOCAL_NAME.test(host)) throw blocked(`Blocked host: ${host}`);
  if (isIP(host)) {
    if (!isPublicIp(host)) throw blocked(`Blocked non-public IP: ${host}`);
    return { url, addresses: [{ address: host, family: isIP(host) }] };
  }

  const [first, ...others] = await lookup(host, { all: true });
  if (!first) throw codedError("ENOTFOUND", `DNS returned no records for ${host}`);
  for (const { address: ip } of [first, ...others]) {
    if (!isPublicIp(ip)) throw blocked(`Blocked non-public resolved IP for ${host}: ${ip}`);
  }
  return { url, addresses: [first, ...others] };
}

function blocked(message: string): Error {
  return codedError("ERR_BLOCKED_URL", message);
}

/** An error with a code, like those of Node. */
export function codedError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}
