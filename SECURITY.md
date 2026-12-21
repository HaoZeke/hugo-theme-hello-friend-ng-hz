# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in this Hugo theme (such as template injection, XSS, unsafe URL handling, or insecure external asset loading), please report it privately via GitHub Security Advisories on the repository rather than opening a public issue.

Include:

- A minimal reproduction (Hugo version, relevant `config.toml` snippet, and page/data input)
- The affected template, stylesheet, script, or helper path
- Expected vs. actual rendered HTML or runtime behavior

## Security Guarantees

- External ecosystem integrations (`antics`, `babbler`, `ookcite`, `meerkat`, `snapper`, `owlrss`) are opt-in and degrade cleanly without third-party runtime dependencies when disabled.
- External service origins and embed endpoints require validated `https://` URLs without embedded credentials.
- Cross-origin iframes refuse same-origin `allow-scripts allow-same-origin` sandboxing and validate `postMessage` origins before applying theme or resize events.
- Client scripts construct DOM nodes using `textContent` and DOM APIs rather than `innerHTML`.
