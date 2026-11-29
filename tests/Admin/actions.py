"""Slow-response and concurrency checks against the disposable Admin fixture."""
import asyncio
import ipaddress
import os
from contextlib import asynccontextmanager
from urllib.parse import urlparse
from playwright.async_api import async_playwright, expect
from button_checks import Desk, records, PASSWORD


@asynccontextmanager
async def delayed(page, pattern, fail=False):
    received, release, done = asyncio.Event(), asyncio.Event(), asyncio.Event()
    calls = []
    async def handler(route):
        calls.append(route.request.post_data_json if route.request.method == 'POST' else route.request.url)
        received.set()
        await release.wait()
        try:
            if fail:
                await route.fulfill(status=422, json={'message':'隔离验收：操作失败'})
            else:
                await route.continue_()
        finally:
            done.set()
    await page.route(pattern, handler)
    try:
        yield received, release, calls
    finally:
        release.set()
        if received.is_set():
            await asyncio.wait_for(done.wait(), 15)
        await page.unroute(pattern, handler)


async def main():
    origin = os.environ['ADMIN_TEST_ORIGIN'].rstrip('/')
    assert ipaddress.ip_address(urlparse(origin).hostname).is_private
    expect.set_options(timeout=15000)
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox','--disable-dev-shm-usage'])
        page = await browser.new_page(viewport={'width':1280,'height':900})
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        await page.goto(origin+'/admin-test?admin_ui=next')
        assert '隔离验收' in await page.title()
        await page.locator('#login-email').fill('admin@admin-test.invalid')
        await page.locator('#login-password').fill(PASSWORD)
        await page.get_by_role('button',name='登录',exact=True).click()
        await expect(page.locator('.sidebar')).to_be_visible()
        d=Desk(page,origin)

        # Same shared button behavior for tables and the dashboard queue.
        for path, endpoint, label in [('server/group','server/group/fetch','刷新列表'),('finance/plan','plan/fetch','刷新列表'),('','system/getQueueStats','刷新队列')]:
            await d.go(path)
            control=page.get_by_role('button',name=label,exact=True)
            await expect(control).to_be_enabled()
            box=await control.bounding_box()
            async with delayed(page,'**/'+endpoint+'**') as (received,release,calls):
                await control.click()
                await asyncio.wait_for(received.wait(),10)
                await expect(control).to_have_attribute('aria-busy','true')
                await expect(control).to_be_disabled()
                await expect(control.locator('.button-spinner')).to_be_visible()
                pending_box=await control.bounding_box()
                assert all(abs(pending_box[key]-box[key]) < 0.5 for key in ['width','height']), (path,box,pending_box)
                await control.press('Enter')
                release.set()
                await expect(control).to_be_enabled()
                assert len(calls)==1, calls
        print('PASS list/dashboard refresh feedback, stable geometry and duplicate guard',flush=True)

        await d.go('user/manage')
        table=page.locator('main .table-scroll')
        await expect(table.locator('tbody tr').first).to_be_visible()
        row=await table.locator('tbody tr').first.element_handle()
        async with delayed(page,'**/user/fetch') as (received,release,calls):
            await page.locator('.pagination select').select_option('10')
            await asyncio.wait_for(received.wait(),10)
            await expect(table).to_have_attribute('aria-busy','true')
            await expect(table.locator('table')).to_have_attribute('inert','')
            assert await row.evaluate('row => row.isConnected'), 'Pagination removed the existing table'
            release.set()
            await expect(table).not_to_have_attribute('aria-busy','true')
            await expect(table.locator('table')).not_to_have_attribute('inert','')
        print('PASS pagination retains table and disables stale row actions until new data arrives',flush=True)

        await d.api('knowledge/save',{'title':'流畅验收知识','category':'验收','language':'zh-CN','body':'<p>测试</p>','show':1})
        await d.go('config/knowledge')
        edit=d.row('流畅验收知识').get_by_role('button',name='编辑',exact=False).first
        async with delayed(page,'**/knowledge/fetch**',True) as (received,release,calls):
            await edit.click()
            await asyncio.wait_for(received.wait(),10)
            await expect(d.dialog.get_by_text('正在加载…',exact=True)).to_be_visible()
            await expect(d.dialog.locator('.edit-form')).to_have_count(0)
            release.set()
            await expect(d.dialog.get_by_role('alert')).to_contain_text('操作失败')
            assert len(calls)==1
        await d.click('重新加载',d.dialog)
        await expect(d.dialog.locator('.edit-form')).to_be_visible()
        await d.close()
        print('PASS async edit feedback, failed load recovery and retry',flush=True)

        await d.go('finance/plan')
        await page.get_by_role('button',name='编辑排序',exact=True).click()
        save=page.get_by_role('button',name='保存排序',exact=True)
        async with delayed(page,'**/plan/sort') as (received,release,calls):
            await save.click()
            await asyncio.wait_for(received.wait(),10)
            await expect(save).to_have_attribute('aria-busy','true')
            await save.press('Enter')
            release.set()
            await expect(page.get_by_role('status')).to_contain_text('排序已保存')
            assert len(calls)==1
        print('PASS sort save feedback and one mutation per click sequence',flush=True)

        machine=await d.api('server/machine/save',{'name':'流畅验收服务器','is_active':True})
        for i in range(2):
            await d.api('server/manage/save',{'name':f'流畅验收节点{i}','type':'shadowsocks','host':'test.invalid','port':'443','server_port':'443','rate':1,'group_ids':['1'],'machine_id':machine['id'],'protocol_settings':{'cipher':'aes-128-gcm'},'show':1,'enabled':True})
        await d.go('server/manage')
        await expect(d.row('流畅验收节点0')).to_be_visible()
        await d.go('server/machine')
        await d.row('流畅验收服务器').get_by_role('button',name='服务器详情 流畅验收服务器',exact=True).click()
        first=d.dialog.locator('tbody tr').filter(has_text='流畅验收节点0').get_by_role('switch')
        other=d.dialog.locator('tbody tr').filter(has_text='流畅验收节点1').get_by_role('switch')
        await expect(first).to_be_checked()
        async with delayed(page,'**/server/manage/update',True) as (received,release,calls):
            await first.click()
            await asyncio.wait_for(received.wait(),10)
            await expect(first).not_to_be_checked()
            await expect(first).to_have_attribute('aria-busy','true')
            await expect(other).to_be_enabled()
            await first.press('Space')
            release.set()
            await expect(first).to_be_checked()
            await expect(d.dialog.get_by_role('alert')).to_contain_text('操作失败')
            assert len(calls)==1
        async with page.expect_response(lambda response: response.url.endswith('/server/manage/update')) as saved:
            await first.click()
        assert (await saved.value).ok
        await expect(first).not_to_have_attribute('aria-busy','true')
        await expect(first).not_to_be_checked()
        assert not next(r for r in records(await d.api('server/manage/getNodes')) if r['name']=='流畅验收节点0')['enabled']
        await d.close()
        await d.go('server/manage')
        await expect(d.row('流畅验收节点0').get_by_text('节点停用',exact=True)).to_be_visible()
        print('PASS server detail node switches: immediate state, rollback, retry, independent rows and persistence',flush=True)

        ticket=await d.api('ticket/fetch?id=1')
        await d.go('user/ticket')
        if ticket['status'] == 1:
            await page.get_by_role('button',name='已关闭',exact=True).click()
        await d.row(ticket['subject']).get_by_role('button',name=ticket['subject'],exact=True).click()
        draft=d.dialog.get_by_placeholder('请输入回复内容，Enter 发送，Shift + Enter 换行')
        await draft.fill('流畅验收已发送')
        async with delayed(page,'**/ticket/reply') as (received,release,calls):
            await draft.press('Enter')
            await asyncio.wait_for(received.wait(),10)
            await expect(d.dialog.get_by_role('button',name='发送中...',exact=True)).to_have_attribute('aria-busy','true')
            await draft.fill('发送期间的新草稿')
            await draft.press('Enter')
            release.set()
            await expect(d.dialog.get_by_role('button',name='发送',exact=True)).to_be_enabled()
            await expect(draft).to_have_value('发送期间的新草稿')
            assert len(calls)==1
        messages=(await d.api('ticket/fetch?id=1'))['messages']
        assert any(m['message']=='流畅验收已发送' for m in messages)
        assert all(m['message']!='发送期间的新草稿' for m in messages)
        await d.close()
        print('PASS ticket reply keyboard guard and preserving a new draft during send',flush=True)

        await d.go('config/system/email/templates')
        subject=page.get_by_label('邮件主题',exact=True)
        await expect(subject).to_be_visible()
        await subject.fill('提交版本')
        save=page.get_by_role('button',name='保存模板',exact=True)
        async with delayed(page,'**/mail/template/save') as (received,release,calls):
            await save.click()
            await asyncio.wait_for(received.wait(),10)
            await expect(save).to_have_attribute('aria-busy','true')
            await subject.fill('保存期间继续编辑')
            await subject.press('Enter')
            release.set()
            await expect(page.get_by_role('status')).to_contain_text('邮件模板已保存')
            await expect(subject).to_have_value('保存期间继续编辑')
            await expect(save).to_be_enabled()
            assert len(calls)==1
        assert (await d.api('mail/template/get?name=verify'))['subject']=='提交版本'
        await save.click()
        await expect(save).to_be_disabled()
        await expect(page.get_by_text('有未保存的修改',exact=True)).to_have_count(0)
        assert (await d.api('mail/template/get?name=verify'))['subject']=='保存期间继续编辑'
        print('PASS mail save duplicate guard and preserving edits made during the request',flush=True)
        assert not errors,errors
        await browser.close()


if __name__ == '__main__':
    asyncio.run(main())
