"""Settings acceptance in the disposable fixture; never run against a live panel."""
import asyncio
import ipaddress
import os
from pathlib import Path
from urllib.parse import urlparse
from playwright.async_api import async_playwright, expect

ORIGIN = os.environ['ADMIN_TEST_ORIGIN'].rstrip('/')
assert ipaddress.ip_address(urlparse(ORIGIN).hostname).is_private
OUT = Path(os.environ.get('ADMIN_TEST_OUTPUT', '/tmp/xboard-admin-qa'))
OUT.mkdir(parents=True, exist_ok=True)
expect.set_options(timeout=30000)

async def main():
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH', '/usr/bin/chromium'), args=['--no-sandbox', '--disable-dev-shm-usage'])
        context = await browser.new_context(viewport={'width': 1440, 'height': 1000}, locale='zh-CN')
        page = await context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        await page.goto(ORIGIN + '/admin-test?admin_ui=next')
        assert '隔离验收' in await page.title()
        await page.locator('#login-email').fill('admin@admin-test.invalid')
        await page.locator('#login-password').fill('Isolated-test-only-2026!')
        await page.get_by_role('button', name='登录', exact=True).click()
        await expect(page.locator('.sidebar')).to_be_visible()
        token = await page.evaluate("sessionStorage.getItem('xboard.next.auth:admin-test')")
        headers = {'Accept': 'application/json', 'Authorization': token}
        api = ORIGIN + '/api/v2/admin-test/config/'
        response = await context.request.get(api + 'fetch?key=subscribe', headers=headers)
        original = (await response.json())['data']['subscribe']['traffic_billing_factor']
        assert original == 2
        for invalid in [None, '', 0, -1, 100.01, 'nan', 1.234]:
            response = await context.request.post(api + 'save', headers=headers, data={'traffic_billing_factor': invalid})
            assert response.status == 422, (invalid, response.status)
        # Unauthenticated callers cannot change billing configuration.
        response = await context.request.post(api + 'save', headers={'Accept': 'application/json'}, data={'traffic_billing_factor': 10})
        assert response.status in (401, 403)
        await page.goto(ORIGIN + '/admin-test?admin_ui=next#/config/system/subscribe')
        field = page.get_by_role('spinbutton', name='全局基准倍率 *', exact=True)
        await expect(field).to_have_value('2')
        await field.fill('1.25')
        requests = []
        release_save = asyncio.Event()
        async def delay_save(route):
            requests.append(route.request.post_data_json)
            await release_save.wait()
            await route.continue_()
        await page.route('**/config/save', delay_save)
        save = page.locator('.settings-panel button[type=submit]')
        await save.click()
        await expect(save).to_be_disabled()
        await expect(save).to_have_text('正在保存…')
        release_save.set()
        await expect(save).to_be_enabled()
        assert requests == [{'traffic_billing_factor': 1.25}], requests
        await page.unroute('**/config/save')
        await page.reload()
        await expect(field).to_have_value('1.25')
        # A failed save must retain the draft and allow retry.
        await field.fill('3')
        await page.route('**/config/save', lambda route: route.fulfill(status=500, content_type='application/json', body='{"message":"测试保存失败"}'))
        await save.click()
        await expect(page.get_by_text('测试保存失败', exact=True)).to_be_visible()
        await expect(field).to_have_value('3')
        await expect(save).to_be_enabled()
        await page.unroute('**/config/save')
        await save.click()
        await expect(save).to_be_enabled()
        await page.reload()
        await expect(field).to_have_value('3')
        await field.fill(str(original))
        await save.click()
        await expect(save).to_be_enabled()
        await page.reload()
        await expect(field).to_have_value('2')
        await page.screenshot(path=str(OUT / 'global-factor-settings.png'), full_page=True)
        await page.set_viewport_size({'width': 390, 'height': 844})
        await expect(field).to_be_visible()
        assert await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
        await page.screenshot(path=str(OUT / 'global-factor-mobile.png'), full_page=True)
        assert not errors, errors
        await browser.close()
        print('PASS factor settings: admin authorization, validation, default, save, pending feedback, failure/retry, reload and mobile layout')

asyncio.run(main())
