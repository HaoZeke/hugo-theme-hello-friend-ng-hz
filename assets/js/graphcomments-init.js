// Externalized GraphComments loader for strict CSP.
(() => {
  const ID_RE = /^[A-Za-z0-9._-]{1,128}$/;
  const SRI_RE = /^(?:sha256-[A-Za-z0-9+/]{43}=|sha384-[A-Za-z0-9+/]{64}|sha512-[A-Za-z0-9+/]{86}==)(?:\s+(?:sha256-[A-Za-z0-9+/]{43}=|sha384-[A-Za-z0-9+/]{64}|sha512-[A-Za-z0-9+/]{86}==))*$/;
  const script = document.currentScript;
  if (!script || !script.dataset) return;

  const id = (script.dataset.graphcommentsId || "").trim();
  const rawIntegrity = (script.dataset.graphcommentsIntegrity || "").trim();
  if (!id || !ID_RE.test(id)) return;

  const integrity = rawIntegrity && SRI_RE.test(rawIntegrity) ? rawIntegrity : "";

  window.gc_params = {
    graphcomment_id: id,
    fixed_header_height: 0
  };

  const tag = document.createElement("script");
  tag.async = true;
  tag.src = "https://graphcomment.com/js/integration.js";
  tag.crossOrigin = "anonymous";
  tag.referrerPolicy = "no-referrer";
  if (integrity) tag.integrity = integrity;
  const nonce = script.nonce || script.getAttribute("nonce") || "";
  if (nonce) tag.nonce = nonce;
  (document.head || document.body).appendChild(tag);
})();
