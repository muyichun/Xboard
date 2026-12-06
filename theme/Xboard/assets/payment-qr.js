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

// Mode 4 renders the 300px QR at the embedded page's origin.
// Center that square, not a larger iframe with blank space on two sides.
// Keep an equal white quiet zone outside the cross-origin document.
const embeddedQrSize = 300;
const embeddedQrPadding = 10;
const qrObservers = new WeakMap();

export function mountEmbeddedAlipayQr(vnode) {
  const container = vnode.el;
  const frame = container.querySelector('iframe');
  const fit = () => {
    const size = Math.min(container.clientWidth, container.clientHeight);
    frame.style.transform = `translate(-50%, -50%) scale(${size / (embeddedQrSize + embeddedQrPadding * 2)})`;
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
