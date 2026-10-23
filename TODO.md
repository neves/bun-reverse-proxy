# Security TODO

Prioritized hardening tasks for the reverse proxy.

## Critical

- [ ] Restrict access to the proxy with authentication and authorization, or limit access through a firewall/VPN. If it is only for local use, bind to `127.0.0.1` instead of `0.0.0.0`.
- [ ] Close the SSRF DNS rebinding gap: connect to a validated IP address while preserving the target hostname for TLS SNI, certificate validation, and the upstream `Host` header. Do not perform a separate unchecked DNS lookup when connecting.
- [ ] Reject all non-public IPv4 and IPv6 destinations, including IPv4-mapped IPv6 addresses and less common reserved, loopback, link-local, multicast, and private ranges.
- [ ] Add network egress rules as defense in depth so the proxy cannot reach internal services or metadata endpoints even if application validation fails.
- [ ] Define a policy for destination hosts. Prefer an origin allowlist when the proxy only needs to reach known services; if arbitrary public destinations are required, retain strict address validation and access controls.
- [ ] Limit forwarded headers. Do not forward client `Authorization`, `Cookie`, or proxy credentials to arbitrary destinations. Use an explicit allowlist, or restrict destinations to trusted hosts when credential forwarding is required.

## High priority

- [ ] Add per-client rate limits and a maximum number of concurrent upstream requests.
- [ ] Enforce maximum request body and response body sizes to control bandwidth and resource consumption.
- [ ] Keep the 15-second upstream timeout and add an idle/body-read timeout if the desired policy requires it.
- [ ] Serve client traffic over HTTPS, either directly or through a trusted TLS-terminating proxy.
- [ ] Avoid logging full target URLs, query strings, credentials, or sensitive header values. Log a request ID, target hostname where appropriate, and a sanitized error category instead.

## Protocol handling

- [ ] Keep filtering hop-by-hop headers, including fields named by the incoming `Connection` header, on both requests and responses.
- [ ] Add regression tests for destination validation, DNS rebinding defenses, credential/header filtering, rate/size limits, and protocol edge cases.
