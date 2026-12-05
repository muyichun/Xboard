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
