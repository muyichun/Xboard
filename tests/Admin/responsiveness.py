"""Interaction regressions; run only in tests/Admin/run.sh's disposable fixture."""
import asyncio
import ipaddress
import os
import re
from urllib.parse import urlparse
from playwright.async_api import async_playwright, expect

ORIGIN = os.environ['ADMIN_TEST_ORIGIN'].rstrip('/')
assert ipaddress.ip_address(urlparse(ORIGIN).hostname).is_private
expect.set_options(timeout=10000)


async def main():
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox', '--disable-dev-shm-usage'])
        page = await browser.new_page(viewport={'width':1280, 'height':900})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        await page.goto(ORIGIN + '/admin-test?admin_ui=next')
        assert '隔离验收' in await page.title()
        await page.locator('#login-email').fill('admin@admin-test.invalid')
        await page.locator('#login-password').fill('Isolated-test-only-2026!')
        await page.get_by_role('button', name='登录', exact=True).click()
        await expect(page.locator('.sidebar')).to_be_visible()
        token = await page.evaluate("sessionStorage.getItem('xboard.next.auth:admin-test')")

        async def api(endpoint, data=None):
            response = await page.request.fetch(ORIGIN + '/api/v2/admin-test/' + endpoint,
                method='GET' if data is None else 'POST', data=data,
                headers={'Authorization':token, 'Accept':'application/json'})
            assert response.status == 200, (endpoint, response.status)
            return await response.json()

        for module in ['notice', 'knowledge']:
            for index in range(2):
                await api(module + '/save', {
                    'title':f'响应验收-{module}-{index}', 'show':1,
                    **({'content':'<p>隔离测试</p>'} if module == 'notice' else
                       {'body':'<p>隔离测试</p>', 'language':'zh-CN', 'category':'响应验收'}),
                })
            await page.goto(ORIGIN + '/admin-test?admin_ui=next#/config/' + module)
            switches = [page.locator('tbody tr').filter(has_text=f'响应验收-{module}-{i}').get_by_role('switch').first for i in range(2)]
            first, other = switches
            await expect(first).to_be_checked()
            before = await first.element_handle()
            received, release = asyncio.Event(), asyncio.Event()
            attempts = []

            async def fail_slow(route):
                attempts.append(route.request.post_data_json)
                if len(attempts) == 1:
                    received.set()
                    await release.wait()
                    await route.fulfill(status=422, json={'message':'隔离验收：保存失败'})
                else:
                    await route.continue_()

            pattern = '**/' + module + '/show'
            await page.route(pattern, fail_slow)
            try:
                await first.click()
                await asyncio.wait_for(received.wait(), 10)
                await expect(first).not_to_be_checked()
                await expect(first).to_have_attribute('aria-busy','true')
                await expect(first.locator('.saving-icon')).to_be_visible()
                await first.press('Space')
                await other.click()
                await expect(other).not_to_have_attribute('aria-busy','true')
                await expect(other).not_to_be_checked()
                release.set()
                await expect(page.get_by_role('alert')).to_contain_text('保存失败')
                await expect(first).to_be_checked()
                assert len(attempts) == 2, attempts
                assert await before.evaluate('e => e.isConnected')
            finally:
                release.set()
                await page.unroute(pattern, fail_slow)

            fetching, fetched, refresh_done = asyncio.Event(), asyncio.Event(), asyncio.Event()
            async def slow_refetch(route):
                fetching.set()
                await fetched.wait()
                await route.continue_()
                refresh_done.set()
            await page.route('**/' + module + '/fetch**', slow_refetch)
            try:
                await first.click()
                await asyncio.wait_for(fetching.wait(), 10)
                await expect(first).not_to_have_attribute('aria-busy','true')
                await expect(first).not_to_be_checked()
            finally:
                fetched.set()
                await asyncio.wait_for(refresh_done.wait(), 10)
                await page.unroute('**/' + module + '/fetch**', slow_refetch)
            records = (await api(module + '/fetch'))['data']
            assert all(not r['show'] for r in records if r['title'].startswith('响应验收-'))
            print('PASS',module,'instant pending state, duplicate guard, concurrent rows, rollback/retry, and unlock before list refetch',flush=True)

        await page.goto(ORIGIN + '/admin-test?admin_ui=next#/config/system')
        description = page.get_by_label('站点描述', exact=True)
        await expect(description).to_be_visible()
        posts = []
        page.on('request', lambda request: posts.append(request.post_data_json) if '/config/save' in request.url else None)
        await description.fill('明确保存一次')
        # Prove the removed 1.5s autosave cannot race an explicit save.
        await page.wait_for_timeout(1800)
        assert not posts, posts
        received, release = asyncio.Event(), asyncio.Event()
        async def hold_save(route):
            received.set()
            await release.wait()
            await route.continue_()
        await page.route('**/config/save', hold_save)
        try:
            await page.get_by_role('button', name='保存设置', exact=True).click()
            await asyncio.wait_for(received.wait(),10)
            await expect(page.get_by_role('button',name='正在保存…',exact=True)).to_be_disabled()
            await page.locator('#field-currency').press('Enter')
            release.set()
            await expect(page.get_by_role('status')).to_have_text('已保存')
        finally:
            release.set()
            await page.unroute('**/config/save', hold_save)
        assert posts == [{'app_description':'明确保存一次'}], posts
        assert (await api('config/fetch?key=site'))['data']['site']['app_description'] == '明确保存一次'
        await page.get_by_role('button',name='保存设置',exact=True).click()
        assert len(posts) == 1, posts
        await description.fill('失败后重试')
        await expect(page.get_by_role('status')).to_have_count(0)
        async def reject_save(route):
            await route.fulfill(status=422,json={'message':'隔离验收：设置失败'})
        await page.route('**/config/save',reject_save)
        await page.get_by_role('button',name='保存设置',exact=True).click()
        await expect(page.get_by_role('alert')).to_contain_text('设置失败')
        await expect(description).to_have_value('失败后重试')
        await page.unroute('**/config/save',reject_save)
        await page.get_by_role('button',name='保存设置',exact=True).click()
        await expect(page.get_by_role('status')).to_have_text('已保存')
        assert (await api('config/fetch?key=site'))['data']['site']['app_description'] == '失败后重试'
        # Edits made while a request is pending must not be reported as saved.
        received.clear()
        release.clear()
        await page.route('**/config/save', hold_save)
        try:
            await description.fill('提交的版本')
            await page.get_by_role('button',name='保存设置',exact=True).click()
            await asyncio.wait_for(received.wait(),10)
            await description.fill('保存期间的新修改')
            release.set()
            await expect(page.get_by_role('button',name='保存设置',exact=True)).to_be_enabled()
            await expect(page.get_by_role('status')).to_have_count(0)
            assert (await api('config/fetch?key=site'))['data']['site']['app_description'] == '提交的版本'
        finally:
            release.set()
            await page.unroute('**/config/save',hold_save)
        await page.get_by_role('button',name='保存设置',exact=True).click()
        await expect(page.get_by_role('status')).to_have_text('已保存')
        assert (await api('config/fetch?key=site'))['data']['site']['app_description'] == '保存期间的新修改'
        await expect(page.locator('.settings-panel .form-footer')).to_have_css('border-top-width','0px')
        await expect(page.locator('.settings-panel .form-footer')).to_have_css('background-color','rgba(0, 0, 0, 0)')
        print('PASS explicit settings save: one request, changed field only, no duplicate/no-op writes, confirmed success, failure/retry and plain footer',flush=True)
        assert not errors, errors
        await browser.close()


asyncio.run(main())
