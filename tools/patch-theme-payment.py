#!/usr/bin/env python3
"""Apply the small payment extension to the vendored user theme, failing on upstream drift.

The repository ships the user theme as a bundle without its Vue sources. Keep the
extension here as a reviewable, repeatable patch; do not re-minify unrelated code.
"""
from pathlib import Path

bundle = Path(__file__).resolve().parents[1] / 'theme/Xboard/assets/umi.js'
source = bundle.read_text()
original = '(_r(),Rr(o,{key:0,value:b.value,class:"pay-qrcode absolute h-full! w-full!",size:"400"},null,8,["value"]))'
replacement = '''(isEmbeddedAlipayQr(b.value)?(_r(),zr("iframe",{key:1,src:b.value,title:"支付宝扫码支付",sandbox:"allow-scripts allow-forms allow-same-origin",referrerpolicy:"no-referrer",class:"pay-qrcode absolute h-full! w-full!",style:{border:"0",background:"#fff"}},null,8,["src"])):(_r(),Rr(o,{key:0,value:b.value,class:"pay-qrcode absolute h-full! w-full!",size:"400"},null,8,["value"])))'''
header = 'import {isEmbeddedAlipayQr} from "./payment-qr.js?v=1";\n'
if source.startswith(header) and source.count(replacement) == 1:
    print('Payment QR patch already applied')
elif source.count(original) == 1 and replacement not in source:
    bundle.write_text(header + source.replace(original, replacement))
    print('Payment QR patch applied')
else:
    raise SystemExit('User theme changed: review the payment component before applying this patch')
