#!/usr/bin/env python3
"""Apply the small payment extension to the vendored user theme, failing on upstream drift.

The repository ships the user theme as a bundle without its Vue sources. Keep the
extension here as a reviewable, repeatable patch; do not re-minify unrelated code.
"""
from pathlib import Path

bundle = Path(__file__).resolve().parents[1] / 'theme/Xboard/assets/umi.js'
source = bundle.read_text()
original = '(_r(),Rr(o,{key:0,value:b.value,class:"pay-qrcode absolute h-full! w-full!",size:"400"},null,8,["value"]))'
previous = '''(isEmbeddedAlipayQr(b.value)?(_r(),zr("iframe",{key:1,src:b.value,title:"支付宝扫码支付",sandbox:"allow-scripts allow-forms allow-same-origin",referrerpolicy:"no-referrer",class:"pay-qrcode absolute h-full! w-full!",style:{border:"0",background:"#fff"}},null,8,["src"])):(_r(),Rr(o,{key:0,value:b.value,class:"pay-qrcode absolute h-full! w-full!",size:"400"},null,8,["value"])))'''
replacement = '''(isEmbeddedAlipayQr(b.value)?(_r(),zr("div",{key:1,class:"pay-qrcode absolute h-full! w-full!",style:{overflow:"hidden",background:"#fff",borderRadius:"4px"},onVnodeMounted:mountEmbeddedAlipayQr,onVnodeBeforeUnmount:unmountEmbeddedAlipayQr},[Ir("iframe",{src:b.value,title:"支付宝扫码支付",sandbox:"allow-scripts allow-forms allow-same-origin",referrerpolicy:"no-referrer",scrolling:"no",tabindex:"-1",style:{display:"block",border:"0",background:"#fff",width:"320px",height:"320px",maxWidth:"none",transformOrigin:"top left",pointerEvents:"none"}},null,8,["src"])])):(_r(),Rr(o,{key:0,value:b.value,class:"pay-qrcode absolute h-full! w-full!",size:"400"},null,8,["value"])))'''
old_header = 'import {isEmbeddedAlipayQr} from "./payment-qr.js?v=1";\n'
header = 'import {isEmbeddedAlipayQr,mountEmbeddedAlipayQr,unmountEmbeddedAlipayQr} from "./payment-qr.js?v=2";\n'
old_box = 'rG={class:"relative max-w-full w-75",style:{"padding-bottom":"100%"}}'
new_box = 'rG={class:"relative",style:{width:"min(300px, calc(100vw - 40px), calc(100dvh - 120px))",aspectRatio:"1 / 1"}}'
if source.startswith(header) and source.count(replacement) == 1 and source.count(new_box) == 1:
    print('Payment QR patch already applied')
else:
    if source.startswith(old_header) and source.count(previous) == 1:
        source = source[len(old_header):].replace(previous, original)
    if source.count(original) != 1 or source.count(old_box) != 1 or replacement in source:
        raise SystemExit('User theme changed: review the payment component before applying this patch')
    bundle.write_text(header + source.replace(original, replacement).replace(old_box, new_box))
    print('Payment QR patch applied')
