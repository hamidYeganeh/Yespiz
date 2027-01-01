// Use the full reference for routing and storage, and a compact number in the UI.
export function orderNumber(reference: string) {
  if(reference.startsWith("YP"))return reference.slice(2,10).toUpperCase();
  return /^FIT[\da-f]{8}-/i.test(reference) ? reference.slice(3, 11).toUpperCase() : reference;
}

export function orderHref(reference: string) {
  return `/orders/details/?ref=${encodeURIComponent(reference)}`;
}

export function supportHref(reference?:string) {
  return "/profile/help/chat"+(reference?"?reference="+encodeURIComponent(reference):"");
}
