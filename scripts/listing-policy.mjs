// Supported-source release approved on 14 September 2026.
// Re-enable only after source-access/link requirements and live validation are resolved.
export function isDeferredListing(item) {
  return /^(?:cheapshark(?:-|$)|epic-paid-direct$)/i.test(String(item?.source || ""));
}
export function isDeferredSource(name) {
  return [
    "cheapshark",
    "cheapshark-f2p",
    "cheapshark-free",
    "stores",
    "f2p",
    "epic-paid-direct",
  ].includes(name);
}
export function deferredStatus(name) {
  return {
    complete: false,
    enabled: false,
    deferred: true,
    scope: "deferred",
    reason:
      name === "epic-paid-direct"
        ? "Direct Epic paid catalogue access is deferred. Epic free promotions remain enabled."
        : "CheapShark collection and display are paused pending source-use approval and compliant deal links.",
  };
}
