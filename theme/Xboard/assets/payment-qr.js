// The website-pay API supplies an embedded QR page, while F2F supplies QR text.
// Only the two official gateways and this exact payment mode may become an iframe.
export function isEmbeddedAlipayQr(value) {
  try {
    const url = new URL(value);
    const business = JSON.parse(url.searchParams.get('biz_content'));
    return url.protocol === 'https:' && !url.username && !url.password && !url.port
      && ['openapi.alipay.com', 'openapi-sandbox.dl.alipaydev.com'].includes(url.hostname)
      && url.pathname === '/gateway.do'
      && url.searchParams.get('method') === 'alipay.trade.page.pay'
      && business?.qr_pay_mode === '4' && business?.qrcode_width === 300;
  } catch {
    return false;
  }
}

// Alipay renders a fixed 300px QR, plus the embedded document's margins.
// Give that cross-origin page a full viewport, then scale the whole viewport.
// Resizing the iframe alone would crop its contents on narrow screens.
const embeddedQrViewport = 320;
const qrObservers = new WeakMap();

export function mountEmbeddedAlipayQr(vnode) {
  const container = vnode.el;
  const frame = container.querySelector('iframe');
  const fit = () => {
    const size = Math.min(container.clientWidth, container.clientHeight);
    frame.style.transform = `scale(${size / embeddedQrViewport})`;
  };
  const observer = new ResizeObserver(fit);
  qrObservers.set(container, observer);
  observer.observe(container);
  fit();
}

export function unmountEmbeddedAlipayQr(vnode) {
  qrObservers.get(vnode.el)?.disconnect();
  qrObservers.delete(vnode.el);
}
