"""Synthetic browser acceptance; use run-navigation-browser.sh on the dev host."""
import asyncio, json, os
from urllib.parse import urlencode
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
        await page.route('https://openapi-sandbox.dl.alipaydev.com/**', lambda route: route.fulfill(
            content_type='text/html', body='<html><body style="margin:0"><div style="width:300px;height:300px;background:#eee">Synthetic QR page</div></body></html>'))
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
        await expect(page.frame_locator('iframe[title="支付宝扫码支付"]').get_by_text('Synthetic QR page')).to_be_visible()
        await page.screenshot(path=str(OUT / 'payment-desktop.png'))
        await page.set_viewport_size({'width': 390, 'height': 844})
        bounds = await frame.bounding_box()
        assert bounds and bounds['x'] >= 0 and bounds['x'] + bounds['width'] <= 390
        await page.screenshot(path=str(OUT / 'payment-mobile.png'))
        await page.keyboard.press('Escape')
        await expect(frame).to_have_count(0)
        await pay.click()
        await expect(frame).to_be_visible()
        status = 3
        await expect(frame).to_have_count(0, timeout=10000)
        await expect(page.get_by_text('已完成', exact=True).first).to_be_visible()
        print('PASS Vibe QR modal, mobile fit, no redirect, close/reopen and completion polling', flush=True)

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
