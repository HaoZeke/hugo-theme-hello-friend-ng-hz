// Externalized Remark42 loader for strict CSP.
(() => {
  const SITE_ID_RE = /^[A-Za-z0-9._-]{1,128}$/;
  const SRI_RE = /^(?:sha256-[A-Za-z0-9+/]{43}=|sha384-[A-Za-z0-9+/]{64}|sha512-[A-Za-z0-9+/]{86}==)(?:\s+(?:sha256-[A-Za-z0-9+/]{43}=|sha384-[A-Za-z0-9+/]{64}|sha512-[A-Za-z0-9+/]{86}==))*$/;
  const script = document.currentScript;
  if (!script || !script.dataset) return;

  const rawHost = (script.dataset.remark42Host || "").trim();
  const siteId = (script.dataset.remark42SiteId || "").trim();
  const rawIntegrity = (script.dataset.remark42Integrity || "").trim();
  if (!rawHost || !SITE_ID_RE.test(siteId)) return;

  let host;
  try {
    const parsed = new URL(rawHost);
    if (
      parsed.protocol !== "https:" ||
      !parsed.hostname ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash
    ) {
      return;
    }
    host = (parsed.origin + parsed.pathname).replace(/\/+$/, "");
  } catch {
    return;
  }

  const integrity = rawIntegrity && SRI_RE.test(rawIntegrity) ? rawIntegrity : "";
  const theme = document.documentElement.getAttribute("data-theme") || "dark";

  window.remark_config = {
    host,
    site_id: siteId,
    components: ["embed"],
    theme
  };

  const tag = document.createElement("script");
  tag.async = true;
  tag.defer = true;
  tag.src = host + "/web/embed.js";
  tag.crossOrigin = "anonymous";
  tag.referrerPolicy = "no-referrer";
  if (integrity) tag.integrity = integrity;
  const nonce = script.nonce || script.getAttribute("nonce") || "";
  if (nonce) tag.nonce = nonce;
  (document.head || document.body).appendChild(tag);
})();
