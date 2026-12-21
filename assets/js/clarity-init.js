// Externalized Microsoft Clarity loader for strict CSP.
(() => {
  const script = document.currentScript;
  const id = script && script.dataset ? (script.dataset.clarityId || "").trim() : "";
  if (!id || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return;
  window.clarity = window.clarity || function () {
    (window.clarity.q = window.clarity.q || []).push(arguments);
  };
  const tag = document.createElement("script");
  tag.async = true;
  tag.referrerPolicy = "strict-origin-when-cross-origin";
  const nonce = script && (script.nonce || script.getAttribute("nonce"));
  if (nonce) tag.nonce = nonce;
  tag.src = "https://www.clarity.ms/tag/" + encodeURIComponent(id);
  const first = document.getElementsByTagName("script")[0];
  if (first && first.parentNode) first.parentNode.insertBefore(tag, first);
  else if (document.head) document.head.appendChild(tag);
})();
