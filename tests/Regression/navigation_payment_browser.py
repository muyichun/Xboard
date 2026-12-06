"""Synthetic browser acceptance; use run-navigation-browser.sh on the dev host."""
import asyncio, json, os
from urllib.parse import urlencode, quote
from pathlib import Path
from playwright.async_api import async_playwright, expect

ORIGIN = os.environ['NAV_TEST_ORIGIN']
assert ORIGIN.startswith('http://172.') and ORIGIN.endswith(':7001')
PASSWORD = 'Isolated-test-only-2026!'
OUT = Path('output/playwright/navigation-payment')
OUT.mkdir(parents=True, exist_ok=True)

async def main():
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH', '/usr/bin/chromium'), args=['--no-sandbox'])
        context = await browser.new_context(locale='zh-CN', viewport={'width': 1360, 'height': 900})
        page = await context.new_page()
        await page.goto(ORIGIN + '/admin-test?admin_ui=next')
        await page.locator('#login-email').fill('admin@admin-test.invalid')
        await page.locator('#login-password').fill(PASSWORD)
        await page.get_by_role('button', name='登录', exact=True).click()
        await expect(page.locator('.dashboard')).to_be_visible()
        await page.goto(ORIGIN + '/admin-test?admin_ui=next#/config/system/site')
        nav = page.get_by_label('导航网站', exact=True)
        await expect(nav).to_have_value('https://go.myjxcloud.com')
        await nav.fill('https://navigation.example.invalid')
        await page.get_by_role('button', name='保存设置', exact=True).click()
        await expect(page.get_by_role('status')).to_contain_text('已保存')
        await page.reload()
        await expect(nav).to_have_value('https://navigation.example.invalid')
        await page.screenshot(path=str(OUT / 'site-settings.png'))
        print('PASS navigation setting visible, saved and persisted', flush=True)

        page = await context.new_page()
        page.on('pageerror', lambda error: print('USER PAGE ERROR:', str(error), flush=True))
        status = 0
        mode = 'vibe'
        qr = 'https://openapi-sandbox.dl.alipaydev.com/gateway.do?' + urlencode({
            'method': 'alipay.trade.page.pay', 'biz_content': json.dumps({'qr_pay_mode': '4', 'qrcode_width': 300}), 'sign': 'synthetic-test-only'})

        async def api(route):
            url = route.request.url
            if '/order/detail' in url:
                data = {'trade_no': 'NAV-QR-TEST', 'status': status, 'period': 'month_price', 'total_amount': 1000,
                        'created_at': 1796515200, 'type': 1, 'plan': {'name': '测试套餐', 'transfer_enable': 100, 'month_price': 1000}}
            elif '/order/getPaymentMethod' in url:
                data = [{'id': 1, 'name': '支付宝测试', 'payment': 'AlipayVibe', 'handling_fee_fixed': 0, 'handling_fee_percent': 0}]
            elif '/order/checkout' in url:
                await route.fulfill(json={'type': 0, 'data': qr if mode == 'vibe' else 'https://qr.alipay.com/synthetic-test-only'})
                return
            elif '/order/check' in url:
                data = status
            else:
                await route.continue_()
                return
            await route.fulfill(json={'data': data})

        await page.route('**/api/v1/user/order/**', api)
        # Never contact Alipay or create a real transaction in browser acceptance.
        # Match the reported Alipay mode-4 page: a 300px inline image at
        # the document origin. Extra iframe space must not bias its center.
        svg = '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300"><rect width="300" height="300" fill="white"/>'
        for x in range(0, 300, 10):
            for y in range(0, 300, 10):
                if (x * 7 + y * 3) % 40 < 20:
                    svg += f'<rect x="{x}" y="{y}" width="10" height="10"/>'
        svg += '</svg>'
        fixture = '<html><body style="margin:0"><img alt="Synthetic QR page" width="300" height="300" src="data:image/svg+xml,' + quote(svg) + '"></body></html>'
        await page.route('https://openapi-sandbox.dl.alipaydev.com/**', lambda route: route.fulfill(
            content_type='text/html', body=fixture))
        await page.goto(ORIGIN + '/#/login')
        form = page.locator('[data-auth-form="login"]')
        await form.locator('input[name=email]').fill('member@admin-test.invalid')
        await form.locator('input[name=password]').fill(PASSWORD)
        await form.locator('button[type=submit]').click()
        await page.wait_for_url('**/#/dashboard', timeout=20000)
        await expect(page.get_by_text('我的订阅', exact=True)).to_be_visible(timeout=20000)
        await expect(page.locator('[data-route-loader]')).to_be_hidden()
        await page.goto(ORIGIN + '/#/order/NAV-QR-TEST')
        pay = page.get_by_role('button', name='结账', exact=True)
        try:
            await pay.click(timeout=15000)
        except Exception:
            print('USER PAGE:', page.url, (await page.locator('body').inner_text())[:1800], flush=True)
            await page.screenshot(path=str(OUT / 'payment-error.png'))
            raise
        frame = page.locator('iframe[title="支付宝扫码支付"]')
        await expect(frame).to_be_visible()
        assert page.url == ORIGIN + '/#/order/NAV-QR-TEST'
        assert len(context.pages) == 2
        assert await frame.get_attribute('sandbox') == 'allow-scripts allow-forms allow-same-origin'
        await expect(page.frame_locator('iframe[title="支付宝扫码支付"]').get_by_alt_text('Synthetic QR page')).to_be_visible()
        for width, height in [(1360, 900), (390, 844), (320, 568), (844, 390), (280, 568)]:
            await page.set_viewport_size({'width': width, 'height': height})
            await page.wait_for_timeout(150)
            bounds = await frame.bounding_box()
            assert bounds and bounds['x'] >= 0 and bounds['y'] >= 0
            assert bounds['x'] + bounds['width'] <= width + 1
            assert bounds['y'] + bounds['height'] <= height + 1
            image = page.frame_locator('iframe[title="支付宝扫码支付"]').get_by_alt_text('Synthetic QR page')
            # Check child coordinates inside its own viewport: Playwright's
            # cross-frame bounding_box does not apply the iframe CSS scale.
            metrics = await image.evaluate("""el => {
                const rect = el.getBoundingClientRect();
                return {width: document.documentElement.clientWidth,
                    height: document.documentElement.clientHeight,
                    scrollWidth: document.documentElement.scrollWidth,
                    scrollHeight: document.documentElement.scrollHeight,
                    left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom};
            }""")
            assert 0 <= metrics['left'] < metrics['right'] <= metrics['width'], metrics
            assert 0 <= metrics['top'] < metrics['bottom'] <= metrics['height'], metrics
            assert metrics['scrollWidth'] <= metrics['width'], metrics
            # An inline image may add a text baseline below its square.
            # It must not reintroduce iframe scrollbars or shift the QR.
            assert await frame.get_attribute('scrolling') == 'no'
            container = await page.locator('div.pay-qrcode').bounding_box()
            assert container
            scale_x = bounds['width'] / metrics['width']
            scale_y = bounds['height'] / metrics['height']
            margins = [bounds['x'] + metrics['left'] * scale_x - container['x'],
                container['x'] + container['width'] - bounds['x'] - metrics['right'] * scale_x,
                bounds['y'] + metrics['top'] * scale_y - container['y'],
                container['y'] + container['height'] - bounds['y'] - metrics['bottom'] * scale_y]
            assert min(margins) >= 6 and max(margins) - min(margins) <= 1, margins
            print(f'PASS centered QR {width}x{height}: margins {[round(x, 2) for x in margins]}', flush=True)
            await page.mouse.move(bounds['x'] + bounds['width'] / 2, bounds['y'] + bounds['height'] / 2)
            await page.mouse.wheel(150, 150)
            assert await image.evaluate('el => window.scrollX === 0 && window.scrollY === 0')
            dialog = await page.locator('[role="dialog"]').bounding_box()
            assert dialog and dialog['x'] >= 0 and dialog['y'] >= 0
            assert dialog['x'] + dialog['width'] <= width + 1 and dialog['y'] + dialog['height'] <= height + 1
            await page.screenshot(path=str(OUT / f'payment-{width}x{height}.png'))
        await page.set_viewport_size({'width': 390, 'height': 844})
        await page.keyboard.press('Escape')
        await expect(frame).to_have_count(0)
        await pay.click()
        await expect(frame).to_be_visible()
        status = 3
        await expect(frame).to_have_count(0, timeout=10000)
        await expect(page.get_by_text('已完成', exact=True).first).to_be_visible()
        print('PASS Vibe QR full image, no scrolling at five viewport sizes, no redirect, close/reopen and completion polling', flush=True)

        status = 0
        mode = 'f2f'
        await page.reload()
        await pay.click()
        await expect(page.locator('.pay-qrcode canvas')).to_be_visible()
        await expect(frame).to_have_count(0)
        print('PASS F2F QR canvas unchanged', flush=True)

        valid = await page.evaluate('async url => (await import("/theme/Xboard/assets/payment-qr.js")).isEmbeddedAlipayQr(url)', qr)
        assert valid
        for invalid in [qr.replace('https:', 'http:'), qr.replace('openapi-sandbox.dl.alipaydev.com', 'evil.example'), qr.replace('gateway.do', 'other'), 'javascript:alert(1)', 'https://qr.alipay.com/test']:
            assert not await page.evaluate('async url => (await import("/theme/Xboard/assets/payment-qr.js")).isEmbeddedAlipayQr(url)', invalid)
        print('PASS embedded gateway allowlist', flush=True)
        await browser.close()

asyncio.run(main())
