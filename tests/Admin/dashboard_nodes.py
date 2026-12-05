"""Dashboard parity and direct node actions on the isolated tests/Admin fixture."""
import asyncio
from datetime import datetime
from zoneinfo import ZoneInfo
import ipaddress
import os
import re
from pathlib import Path
from urllib.parse import urlparse, parse_qs

from playwright.async_api import async_playwright, expect
from actions import delayed
from button_checks import Desk, PASSWORD, records


async def main():
    origin = os.environ['ADMIN_TEST_ORIGIN'].rstrip('/')
    assert ipaddress.ip_address(urlparse(origin).hostname).is_private
    output = Path(os.getenv('ADMIN_TEST_OUTPUT', '/tmp/xboard-admin-qa'))
    output.mkdir(parents=True, exist_ok=True)
    expect.set_options(timeout=15000)
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox', '--disable-dev-shm-usage'])
        context = await browser.new_context(viewport={'width': 1440, 'height': 1000}, locale='zh-CN', timezone_id='Asia/Shanghai', reduced_motion='reduce')
        p = await context.new_page()
        errors = []
        p.on('pageerror', lambda error: errors.append(str(error)))
        await p.goto(origin + '/admin-test?admin_ui=next')
        assert '隔离验收' in await p.title()
        await p.locator('#login-email').fill('admin@admin-test.invalid')
        await p.locator('#login-password').fill(PASSWORD)
        await p.get_by_role('button', name='登录', exact=True).click()
        await expect(p.locator('.sidebar')).to_be_visible()
        d = Desk(p, origin)

        # Real daily records at midnight: both lists must show the expected changes.
        for node, user, text, tone in [
            ('增长排行节点', 'rank-up@', '100.0%', 'rank-up'),
            ('下降排行节点', 'rank-down@', '50.0%', 'rank-down'),
            ('持平排行节点', 'rank-flat@', '持平', 'muted'),
            ('新增排行节点', 'rank-new@', '无对比', 'muted'),
        ]:
            for name in [node, user]:
                change = p.locator('.rank-list > div').filter(has_text=name).locator('.rank-change')
                await expect(change).to_have_text(text)
                await expect(change).to_have_class('rank-change ' + tone)
                await expect(change).to_have_attribute('aria-label', re.compile('较昨日'))
        await expect(p.locator('.rank-change').get_by_text('0%', exact=True)).to_have_count(0)

        # The same API/period in the legacy dashboard must return identical values.
        captures = {'next': {}, 'legacy': {}}
        async def collect(response, ui):
            if '/stat/getTrafficRank?' in response.url and response.ok:
                params = parse_qs(urlparse(response.url).query)
                captures[ui][params['type'][0]] = (params, (await response.json())['data'])
        p.on('response', lambda r: collect(r, 'next'))
        await p.reload()
        await expect(p.locator('.rank-change.rank-up').first).to_be_visible()
        old = await context.new_page()
        old.on('response', lambda r: collect(r, 'legacy'))
        await old.goto(origin + '/admin-test?admin_ui=legacy')
        await old.locator('input[type="password"]').wait_for()
        await old.locator('input').first.fill('admin@admin-test.invalid')
        await old.locator('input[type="password"]').fill(PASSWORD)
        await old.locator('input[type="password"]').press('Enter')
        await expect(old.get_by_text('增长排行节点', exact=True)).to_be_visible()
        await expect(old.get_by_text('rank-up@admin-test.invalid', exact=True)).to_be_visible()
        for kind in ['node', 'user']:
            next_params, next_data = captures['next'][kind]
            legacy_params, legacy_data = captures['legacy'][kind]
            legacy_start = datetime.fromtimestamp(int(legacy_params['start_time'][0]), ZoneInfo('Asia/Shanghai'))
            assert next_params['start_date'] == [legacy_start.strftime('%Y-%m-%d')], kind
            assert next_params['end_date'] == next_params['start_date'], kind
            assert next_data == legacy_data, kind
        await old.close()
        for theme in ['light']:
            await p.locator('.dashboard-ranks').screenshot(path=output / f'rank-{theme}.png')
        # Recent/custom ranges include whole days and a complete preceding period.
        for days in ['7', '30', '-1', '0']:
            await p.get_by_label('排行时间范围').first.select_option(days)
            await expect(p.locator('.rank-list').first).to_contain_text('增长排行节点')
            if days == '-1':
                await expect(p.get_by_label('开始日期').last).to_be_visible()
        print('PASS real midnight ranks, legacy parity, arrows, flat/no-history and date ranges', flush=True)

        await d.go('server/manage')
        row = d.row('增长排行节点')
        await expect(row).to_be_visible()
        for theme in ['light']:
            for cell, left, right in [('.node-name-cell', 'button.text-link', '.protocol-badge'), ('.node-machine-cell', 'button.text-link', '.status-badge')]:
                a, b = await row.locator(cell).locator(left).bounding_box(), await row.locator(cell).locator(right).bounding_box()
                assert abs(a['y'] + a['height'] / 2 - b['y'] - b['height'] / 2) < 2
                assert b['x'] >= a['x'] + a['width']
            await p.locator('.table-scroll').first.screenshot(path=output / f'nodes-{theme}.png')

        # Delayed copy: no modal, one request and exactly one hidden copy in SQLite.
        before = records(await d.api('server/manage/getNodes'))
        async with delayed(p, '**/server/manage/copy') as (received, release, calls):
            await d.menu(row, '复制节点')
            await asyncio.wait_for(received.wait(), 10)
            await expect(p.get_by_role('dialog')).to_have_count(0)
            trigger = row.get_by_role('button', name=re.compile('^操作|^更多操作'))
            await expect(trigger).to_be_disabled()
            await expect(trigger).to_have_attribute('aria-busy', 'true')
            await trigger.press('Enter')
            release.set()
            await expect(trigger).to_be_enabled()
            assert len(calls) == 1
        after = records(await d.api('server/manage/getNodes'))
        copies = [n for n in after if n['id'] not in {r['id'] for r in before}]
        assert len(copies) == 1 and not copies[0]['show'] and copies[0]['u'] == 0 and copies[0]['d'] == 0
        async with delayed(p, '**/server/manage/copy', True) as (received, release, calls):
            await d.menu(row, '复制节点')
            await asyncio.wait_for(received.wait(), 10)
            release.set()
            await expect(p.get_by_role('alert')).to_contain_text('操作失败')
        assert len(records(await d.api('server/manage/getNodes'))) == len(after)
        # Successful retry and refresh still work after a rejected copy.
        async with p.expect_response(lambda r: r.url.endswith('/server/manage/copy')) as retried:
            await d.menu(row, '复制节点')
        assert (await retried.value).ok
        await expect(p.get_by_role('dialog')).to_have_count(0)
        assert len(records(await d.api('server/manage/getNodes'))) == len(after) + 1
        print('PASS direct copy, pending/duplicate guard, hidden copy, failure and retry', flush=True)

        await row.get_by_role('button', name='增长排行节点', exact=True).click()
        picker = d.dialog.locator('#field-machine_id')
        for theme in ['light']:
            await picker.click()
            for key, label, color in [('up', '在线', 'green'), ('down', '离线', 'red'), ('flat', '未激活', 'gray'), ('new', '从未上报', 'orange')]:
                option = p.get_by_role('option').filter(has_text='排行验收服务器-' + key)
                await expect(option).to_contain_text(label)
                await expect(option).to_contain_text('SID:')
                await expect(option.locator('.status-dot')).to_have_class('status-dot ' + color)
            await p.locator('.machine-select-popup').screenshot(path=output / f'machines-{theme}.png')
            await p.keyboard.press('Escape')
            await expect(d.dialog).to_be_visible()
        machines = records(await d.api('server/machine/fetch'))
        offline = next(m for m in machines if m['name'] == '排行验收服务器-down')
        original = next(n for n in before if n['name'] == '增长排行节点')
        await picker.click()
        await p.get_by_role('option').filter(has_text='排行验收服务器-down').click()
        await expect(picker).to_contain_text('离线')
        await d.save('server/manage/save')
        saved = next(n for n in records(await d.api('server/manage/getNodes')) if n['id'] == original['id'])
        assert saved['machine_id'] == offline['id']
        await row.get_by_role('button', name='增长排行节点', exact=True).click()
        await picker.press('Space')
        await p.keyboard.press('Home')
        await p.keyboard.press('Enter')
        await expect(picker).to_contain_text('独立部署')
        await d.save('server/manage/save')
        assert not next(n for n in records(await d.api('server/manage/getNodes')) if n['id'] == original['id'])['machine_id']
        await p.set_viewport_size({'width': 390, 'height': 844})
        await row.get_by_role('button', name='增长排行节点', exact=True).click()
        await picker.click()
        box = await p.locator('.machine-select-popup').bounding_box()
        assert box['x'] >= 0 and box['x'] + box['width'] <= 390
        await p.screenshot(path=output / 'machines-mobile.png')
        await p.keyboard.press('Escape')
        await d.close()
        print('PASS machine statuses, inline table cells, keyboard selection, persisted binding and mobile layout', flush=True)
        assert not errors, errors
        await browser.close()


if __name__ == '__main__':
    asyncio.run(main())
