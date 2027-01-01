// Trusted Types policy helpers for strict CSP (`require-trusted-types-for 'script'`).
// Registers the named theme policy ("hello-friend-ng-hz") for first-party DOM sinks and an
// audited "default" policy for same-origin / allowlisted vendor scripts (Babbler, MathJax, webR).

export interface TrustedHTML {
  readonly __brand?: "TrustedHTML";
  toString(): string;
}

export interface TrustedScriptURL {
  readonly __brand?: "TrustedScriptURL";
  toString(): string;
}

export interface TrustedTypePolicyOptions {
  createHTML?: (input: string) => string;
  createScript?: (input: string) => string;
  createScriptURL?: (input: string) => string;
}

export interface TrustedTypePolicy {
  readonly name: string;
  createHTML(input: string): TrustedHTML;
  createScript(input: string): never;
  createScriptURL(input: string): TrustedScriptURL;
}

export interface TrustedTypePolicyFactory {
  createPolicy(name: string, rules?: TrustedTypePolicyOptions): TrustedTypePolicy;
  defaultPolicy?: TrustedTypePolicy | null;
}

const POLICY_NAME = "hello-friend-ng-hz";
const CONTROL_OR_BACKSLASH = /[\x00-\x1f\x7f\\]/;
const UNSAFE_HTML_ELEMENTS =
  "script, iframe, object, embed, base, meta, link, form, style, noscript, template";
const VOID_HTML_ELEMENTS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);
const URL_ATTRS = new Set(["href", "src", "xlink:href", "action", "formaction", "poster"]);
const UNSAFE_SCHEME = /^(?:(?:javascript|vbscript):|data:text\/html)/i;

const initializedFactories = new WeakSet<TrustedTypePolicyFactory>();

function factory(): TrustedTypePolicyFactory | undefined {
  return (globalThis as { trustedTypes?: TrustedTypePolicyFactory }).trustedTypes;
}

function allowedThirdPartyOrigins(): Set<string> {
  const origins = new Set<string>();
  const raw = typeof document !== "undefined" ? (document.documentElement?.dataset.trustedScriptOrigins ?? "") : "";
  for (const token of raw.split(/\s+/).filter(Boolean)) {
    if (CONTROL_OR_BACKSLASH.test(token)) continue;
    try {
      const parsed = new URL(token);
      if (parsed.protocol === "https:" && parsed.hostname && !parsed.username && !parsed.password) {
        origins.add(parsed.origin);
      }
    } catch {
      // Ignore malformed origin entries.
    }
  }
  return origins;
}

function validateScriptUrl(input: string, allowAnyHttps: boolean): string {
  const trimmed = input.trim();
  if (!trimmed || trimmed.startsWith("//") || CONTROL_OR_BACKSLASH.test(trimmed)) {
    throw new TypeError(`Blocked untrusted script URL: ${input}`);
  }
  const base = typeof location !== "undefined" ? location.href : undefined;
  let parsed: URL;
  try {
    parsed = new URL(trimmed, base);
  } catch {
    throw new TypeError(`Blocked malformed script URL: ${input}`);
  }
  if (!/^https?:$/.test(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) {
    throw new TypeError(`Blocked untrusted script URL: ${input}`);
  }
  const isSameOrigin = typeof location !== "undefined" && parsed.origin === location.origin;
  if (isSameOrigin) return trimmed;
  if (parsed.protocol === "https:" && (allowAnyHttps || allowedThirdPartyOrigins().has(parsed.origin))) {
    return trimmed;
  }
  throw new TypeError(`Blocked cross-origin script URL: ${input}`);
}

function escapeHtmlText(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function escapeHtmlAttr(value: string): string {
  return escapeHtmlText(value).replaceAll('"', "&quot;");
}

function serializeChildNodes(parent: Node): string {
  let out = "";
  for (const node of [...parent.childNodes]) {
    if (node.nodeType === 3) {
      out += escapeHtmlText(node.nodeValue ?? "");
    } else if (node.nodeType === 1) {
      const el = node as Element;
      const tag = el.localName || el.tagName.toLowerCase();
      let attrs = "";
      for (const attr of [...el.attributes]) {
        attrs += ` ${attr.name}="${escapeHtmlAttr(attr.value)}"`;
      }
      if (VOID_HTML_ELEMENTS.has(tag)) {
        out += `<${tag}${attrs}>`;
      } else {
        out += `<${tag}${attrs}>${serializeChildNodes(el)}</${tag}>`;
      }
    }
  }
  return out;
}

function sanitizeFallbackHtml(input: string): string {
  if (!input) return "";
  const doc = parseMarkup(input, "text/html");
  for (const element of [...doc.body.querySelectorAll(UNSAFE_HTML_ELEMENTS)]) {
    element.remove();
  }
  for (const element of [...doc.body.querySelectorAll("*")]) {
    for (const attr of [...element.attributes]) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on")) {
        element.removeAttribute(attr.name);
        continue;
      }
      if (URL_ATTRS.has(name)) {
        const compact = attr.value.replace(/[\x00-\x20\x7f]+/g, "");
        if (UNSAFE_SCHEME.test(compact)) {
          element.removeAttribute(attr.name);
        }
      }
    }
  }
  return serializeChildNodes(doc.body);
}

// The theme initializer, service worker setup and reader are built separately.
// Keep the policy in a closure. Other bundles need only the inert parser and
// the checked script URL operation, never a way to turn a string into TrustedHTML.
const operationsKey = Symbol.for("hello-friend-ng-hz.trusted-types.v1");
interface Operations {
  parse(markup: string, type: DOMParserSupportedType): Document;
  scriptURL(url: string): TrustedScriptURL;
}

function operations(tt: TrustedTypePolicyFactory): Operations {
  const shared = tt as TrustedTypePolicyFactory & { readonly [operationsKey]?: Operations };
  const cached = shared[operationsKey];
  if (cached) return cached;
  const policy = tt.createPolicy(POLICY_NAME, {
    createHTML: (input: string) => input,
    createScript: () => {
      throw new TypeError("Inline script execution is disallowed by policy");
    },
    createScriptURL: (input: string) => validateScriptUrl(input, true),
  });
  const api = Object.freeze({
    parse(markup: string, type: DOMParserSupportedType): Document {
      const input = policy.createHTML(markup) as unknown as string;
      return new DOMParser().parseFromString(input, type);
    },
    scriptURL(url: string): TrustedScriptURL {
      return policy.createScriptURL(url);
    },
  });
  Object.defineProperty(tt, operationsKey, { value: api });
  return api;
}

/**
 * Registers the theme's named Trusted Types policy and an audited default policy for
 * third-party widgets (such as Babbler comments and MathJax/webR runtime chunks).
 */
export function initTrustedTypes(): void {
  const tt = factory();
  if (!tt || initializedFactories.has(tt)) return;
  operations(tt);
  initializedFactories.add(tt);
  if (!tt.defaultPolicy) {
    try {
      tt.createPolicy("default", {
        createHTML: sanitizeFallbackHtml,
        createScript: () => {
          throw new TypeError("Inline script execution is disallowed by default policy");
        },
        createScriptURL: (input: string) => validateScriptUrl(input, false),
      });
    } catch {
      // Another script or policy directive already created or restricted the default policy.
    }
  }
}

/**
 * Validates and wraps a script/worker URL as a TrustedScriptURL when the browser supports
 * Trusted Types. Rejects non-HTTP(S), credentialed, or control-character URLs everywhere.
 */
export function trustedScriptURL(url: string): string {
  const valid = validateScriptUrl(url, true);
  const tt = factory();
  if (!tt) return valid;
  return operations(tt).scriptURL(valid) as unknown as string;
}

/**
 * Parses HTML, XHTML, or SVG markup in an inert DOMParser document using the named
 * Trusted Types policy so strict Trusted Types enforcement never blocks sanitization or
 * read-only parsing.
 */
export function parseMarkup(markup: string, type: DOMParserSupportedType): Document {
  const tt = factory();
  if (tt) return operations(tt).parse(markup, type);
  return new DOMParser().parseFromString(markup, type);
}
