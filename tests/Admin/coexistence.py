"""Old/new admin round trips on the disposable tests/Admin fixture, never a live panel."""

import asyncio
import ipaddress
import os
import re
import traceback
from pathlib import Path
from urllib.parse import urlparse

from playwright.async_api import async_playwright, expect
from button_checks import Desk, PASSWORD, records

ORIGIN = os.environ["ADMIN_TEST_ORIGIN"].rstrip("/")
assert ipaddress.ip_address(urlparse(ORIGIN).hostname).is_private
expect.set_options(timeout=30000)


async def legacy_go(p, path):
    target = ORIGIN + "/admin-test?admin_ui=legacy#/" + path
    # Legacy keeps its own list cache; refresh it when returning to the same page.
    if p.url == target:
        await p.reload(wait_until="domcontentloaded")
    else:
        await p.goto(target, wait_until="domcontentloaded")


async def legacy_edit(p, path, name):
    await legacy_go(p, path)
    row = p.locator("tbody tr").filter(has_text=name).first
    await expect(row).to_be_visible()
    edit = row.get_by_role("button", name=re.compile("^编辑"))
    if await edit.count():
        await edit.click()
    else:
        await row.get_by_role("button", name="操作", exact=True).click()
        await p.get_by_text("编辑", exact=True).filter(visible=True).click()
    dialog = p.get_by_role("dialog").last
    await expect(dialog).to_be_visible()
    return dialog


async def legacy_save(p, endpoint):
    dialog = p.get_by_role("dialog").last
    submit = dialog.locator('button[type="submit"]')
    if not await submit.count():
        submit = dialog.get_by_role("button", name=re.compile("^(提交|保存|确认)$")).last
    async with p.expect_response(lambda r: r.url.split("?")[0].endswith("/" + endpoint) and r.request.method == "POST") as result:
        await submit.click()
    r = await result.value
    assert r.ok, (endpoint, r.status, await r.text())
    payload = await r.json()
    assert payload.get("data") is not False and payload.get("status") != "fail", endpoint
    await expect(p.get_by_role("dialog")).to_have_count(0)


def subset(actual, expected, path=""):
    """Defaults may be added, but supplied business settings must survive both UIs."""
    for key, value in expected.items():
        label = path + "." + key
        if isinstance(value, dict):
            assert isinstance(actual.get(key), dict), label
            subset(actual[key], value, label)
        else:
            assert actual.get(key) == value, (label, actual.get(key), value)


async def plan_roundtrip(d, old):
    name = d.tag + "套餐"
    await d.go("finance/plan")
    await d.click("添加套餐")
    await d.fill("name", name)
    await d.select("group_id", 1)
    for key, value in {"transfer_enable": 137, "speed_limit": 123, "device_limit": 3, "capacity_limit": 17,
                       "prices.monthly": 8.73, "prices.quarterly": 26.19, "prices.onetime": 101.25, "prices.reset_traffic": 3.07}.items():
        await d.fill(key, value)
    await d.fill("content", "# 并行验收\n套餐价格以元保存。")
    await d.save("plan/save")
    dialog = await legacy_edit(old, "finance/plan", name)
    for key, value in {"transfer_enable": "137", "speed_limit": "123", "device_limit": "3", "prices.monthly": "8.73",
                       "prices.quarterly": "26.19", "prices.onetime": "101.25", "prices.reset_traffic": "3.07"}.items():
        await expect(dialog.locator(f'input[name="{key}"]')).to_have_value(value)
    await dialog.locator('input[name="transfer_enable"]').fill("149")
    await dialog.locator('input[name="prices.monthly"]').fill("9.87")
    await legacy_save(old, "plan/save")
    await d.go("finance/plan")
    await d.click("编辑 " + name, d.row(name))
    await expect(d.dialog.locator("#field-transfer_enable")).to_have_value("149")
    await expect(d.dialog.locator('[id="field-prices.monthly"]')).to_have_value("9.87")
    await d.fill("name", name + "复核")
    await d.save("plan/save")
    plan = next(r for r in await d.api("plan/fetch") if r["name"] == name + "复核")
    subset(plan, {"transfer_enable": 149, "speed_limit": 123, "device_limit": 3, "capacity_limit": 17})
    assert {k: float(v) for k, v in plan["prices"].items()} == {"monthly": 9.87, "quarterly": 26.19, "onetime": 101.25, "reset_traffic": 3.07}
    dialog = await legacy_edit(old, "finance/plan", plan["name"])
    await expect(dialog.locator('input[name="prices.monthly"]')).to_have_value("9.87")
    await old.keyboard.press("Escape")
    await d.api("plan/drop", {"id": plan["id"]})
    print("PASS coexistence plan: new create → legacy edit → new edit → legacy read; GB, decimal prices and limits", flush=True)


PROTOCOLS = {
    "shadowsocks": {"cipher": "aes-256-gcm"},
    "vmess": {"network": "ws", "tls": 1, "tls_settings": {"server_name": "tls.invalid"}, "network_settings": {"path": "/coexist"}},
    "vless": {"network": "tcp", "tls": 1, "flow": "xtls-rprx-vision", "tls_settings": {"server_name": "tls.invalid"}},
    "trojan": {"network": "tcp", "tls": 1, "tls_settings": {"server_name": "tls.invalid"}},
    "hysteria": {"version": 2, "tls": {"server_name": "tls.invalid"}, "bandwidth": {"up": 70, "down": 180}},
    "tuic": {"version": 5, "tls": {"server_name": "tls.invalid"}, "congestion_control": "bbr", "alpn": ["h3"]},
    "socks": {"tls": 0},
    "http": {"tls": 0},
    "naive": {"tls": 1, "tls_settings": {"server_name": "tls.invalid"}},
    "mieru": {"transport": "TCP"},
    "anytls": {"tls": {"server_name": "tls.invalid"}},
}


async def node_roundtrips(d, old):
    for kind, settings in PROTOCOLS.items():
        name = d.tag + kind
        await d.api("server/manage/save", {"name": name, "type": kind, "host": "node.invalid", "port": "443", "server_port": "8443",
                    "rate": 1.25, "transfer_enable": 137 * 1024**3, "group_ids": ["1"], "show": 0, "enabled": False,
                    "protocol_settings": settings})
        await d.go("server/manage")
        # API fixture setup bypasses the UI cache; explicitly refresh the new row.
        await d.click("刷新列表")
        await d.row(name).get_by_role("button", name=name, exact=True).click()
        await expect(d.dialog.locator("#field-transfer_enable")).to_have_value("137")
        await d.fill("rate", 1.5)
        await d.save("server/manage/save")
        dialog = await legacy_edit(old, "server/manage", name)
        await expect(dialog.locator('input[name="rate"]')).to_have_value("1.5")
        await expect(dialog.locator('input[name="transfer_enable_gb"]')).to_have_value(re.compile(r"^137(?:\.0+)?$"))
        await dialog.locator('input[name="rate"]').fill("2.5")
        await legacy_save(old, "server/manage/save")
        await d.go("server/manage")
        await d.row(name).get_by_role("button", name=name, exact=True).click()
        await expect(d.dialog.locator("#field-rate")).to_have_value("2.5")
        await d.fill("host", "updated.invalid")
        await d.save("server/manage/save")
        node = next(r for r in await d.api("server/manage/getNodes") if r["name"] == name)
        subset(node, {"type": kind, "host": "updated.invalid", "rate": 2.5, "transfer_enable": 137 * 1024**3,
                      "show": False, "enabled": False, "protocol_settings": settings})
        assert str(node["port"]) == "443" and str(node["server_port"]) == "8443"
        assert [str(i) for i in node["group_ids"]] == ["1"]
        await legacy_go(old, "server/manage")
        await expect(old.locator("tbody tr").filter(has_text=name)).to_contain_text("updated.invalid")
        await d.api("server/manage/drop", {"id": node["id"]})
        print("PASS coexistence node", kind, "protocol settings, GB, rate, ports, visibility and disabled state", flush=True)


async def entry_checks(d, old):
    for query, next_ui in [("", False), ("?admin_ui=legacy", False), ("?admin_ui=next", True)]:
        html = await (await d.p.request.get(ORIGIN + "/admin-test" + query)).text()
        assert ("/assets/admin-next/" in html) == next_ui, query
    await d.api("config/save", {"admin_ui": "next"})
    try:
        for query, next_ui in [("", True), ("?admin_ui=legacy", False), ("?admin_ui=next", True)]:
            html = await (await d.p.request.get(ORIGIN + "/admin-test" + query)).text()
            assert ("/assets/admin-next/" in html) == next_ui, query
    finally:
        await d.api("config/save", {"admin_ui": "legacy"})
    await d.go("finance/order?status=0")
    await d.click("用户菜单")
    link = d.p.get_by_role("link", name="原版管理端", exact=True)
    await expect(link).to_have_attribute("href", "/admin-test?admin_ui=legacy#/finance/order?status=0")
    await d.click("用户菜单")
    await d.click("用户菜单")
    await d.click("退出登录")
    await expect(d.p.locator("#login-email")).to_be_visible()
    await legacy_go(old, "finance/plan")
    await expect(old.get_by_role("button", name="添加套餐", exact=True)).to_be_visible()
    await expect(old.locator('input[type="password"]')).to_have_count(0)
    print("PASS coexistence entry: legacy default, explicit overrides, configurable default, route fallback, independent sessions", flush=True)


async def settings_roundtrip(d, old):
    original = (await d.api("config/fetch?key=site"))["site"]
    await d.go("config/system")
    await expect(d.p.locator("#field-app_description")).to_have_value(original["app_description"])
    await d.p.locator("#field-app_description").fill(d.tag + "新版设置")
    async with d.p.expect_response(lambda r: r.url.endswith("/config/save")) as result:
        await d.click("保存设置")
    assert (await result.value).ok
    await legacy_go(old, "config/system")
    description = old.locator('input[name="app_description"]')
    await expect(description).to_have_value(d.tag + "新版设置")
    async with old.expect_response(lambda r: r.url.endswith("/config/save") and r.request.method == "POST") as result:
        await description.fill(d.tag + "旧版设置")
    assert (await result.value).ok
    await d.p.reload()
    await expect(d.p.locator("#field-app_description")).to_have_value(d.tag + "旧版设置")
    # Keep a new-UI draft open while the old UI edits another field in the same group.
    await d.p.locator("#field-app_description").fill(d.tag + "新版草稿")
    async with old.expect_response(lambda r: r.url.endswith("/config/save") and r.request.method == "POST") as result:
        await old.locator('input[name="tos_url"]').fill("https://terms.invalid/coexistence")
    assert (await result.value).ok
    async with d.p.expect_response(lambda r: r.url.endswith("/config/save")) as result:
        await d.click("保存设置")
    saved = await result.value
    assert saved.ok
    assert saved.request.post_data_json == {"app_description": d.tag + "新版草稿"}
    current = (await d.api("config/fetch?key=site"))["site"]
    assert current["app_description"] == d.tag + "新版草稿"
    assert current["tos_url"] == "https://terms.invalid/coexistence"
    assert current["app_name"] == original["app_name"] and current["currency"] == original["currency"]
    await legacy_go(old, "config/system")
    await expect(description).to_have_value(d.tag + "新版草稿")
    await legacy_go(old, "finance/plan")  # Cancel old form debounce before restoring the fixture.
    await d.api("config/save", {"app_description": original["app_description"], "tos_url": original["tos_url"]})
    print("PASS coexistence settings: both directions; new save preserves a legacy change made while the draft is open", flush=True)


async def coupon_roundtrips(d, old):
    for kind, value, changed in [("1", "12.34", "19.87"), ("2", "15", "25")]:
        name = d.tag + "优惠" + kind
        await d.go("finance/coupon")
        await d.click("添加优惠券")
        await d.fill("name", name)
        await d.select("type", kind)
        await d.fill("value", value)
        await d.fill("limit_use", 37)
        await d.fill("limit_use_with_user", 2)
        await d.save("coupon/generate")
        dialog = await legacy_edit(old, "finance/coupon", name)
        await expect(dialog.locator('input[name="value"]')).to_have_value(value)
        await dialog.locator('input[name="value"]').fill(changed)
        await legacy_save(old, "coupon/generate")
        await d.go("finance/coupon")
        await d.click("编辑 " + name, d.row(name))
        await expect(d.dialog.locator("#field-value")).to_have_value(changed)
        await d.fill("limit_use", 39)
        await d.save("coupon/generate")
        coupon = next(r for r in records(await d.api("coupon/fetch", {})) if r["name"] == name)
        subset(coupon, {"type": int(kind), "value": round(float(changed) * 100) if kind == "1" else int(changed), "limit_use": 39, "limit_use_with_user": 2})
        await d.api("coupon/drop", {"id": coupon["id"]})
    print("PASS coexistence coupons: yuan/cents and percentage round trips, use limits", flush=True)


async def content_roundtrips(d, old):
    for path, button, prefix, body in [("config/notice", "添加公告", "notice", "content"), ("config/knowledge", "添加知识", "knowledge", "body")]:
        title = d.tag + prefix
        await d.go(path)
        await d.click(button)
        await d.fill("title", title)
        await d.fill(body, "# 新版正文\n\n保留 **Markdown** 与 [链接](https://docs.invalid)。")
        if prefix == "knowledge":
            await d.fill("category", "并行验收")
        await d.save(prefix + "/save")
        dialog = await legacy_edit(old, path, title)
        editor = dialog.locator("textarea").first
        assert "# 新版正文" in await editor.input_value()
        await editor.fill("# 旧版正文\n\n保留 **Markdown** 与 [链接](https://docs.invalid)。")
        await legacy_save(old, prefix + "/save")
        await d.go(path)
        await d.click("编辑 " + title, d.row(title))
        assert "# 旧版正文" in await d.dialog.locator(f"#field-{body}").input_value()
        await d.fill("title", title + "复核")
        await d.save(prefix + "/save")
        entry = next(r for r in records(await d.api(prefix + "/fetch")) if r["title"] == title + "复核")
        if prefix == "knowledge":
            entry = await d.api("knowledge/fetch?id=" + str(entry["id"]))
        assert entry[body] == "# 旧版正文\n\n保留 **Markdown** 与 [链接](https://docs.invalid)。"
        await d.api(prefix + "/drop", {"id": entry["id"]})
    print("PASS coexistence notices and knowledge: create, Markdown edit and title update across both UIs", flush=True)


async def user_roundtrip(d, old):
    account = "coexist" + d.tag.removeprefix("验收")
    email = account + "@admin-test.invalid"
    await d.api("user/generate", {"email_prefix": account, "email_suffix": "admin-test.invalid", "plan_id": 1})
    await d.go("user/manage")
    await d.menu(d.row(email), "编辑")
    for key, value in {"balance": 12.34, "commission_balance": 9.87, "u": 0.25, "d": 1.5, "transfer_enable": 137}.items():
        await d.fill(key, value)
    await d.fill("expired_at", "2028-06-15T14:35")
    await d.save("user/update")
    dialog = await legacy_edit(old, "user/manage", email)
    await expect(dialog.get_by_placeholder("请输入余额", exact=True)).to_have_value("12.34")
    await expect(dialog.get_by_placeholder("请输入佣金余额", exact=True)).to_have_value("9.87")
    await dialog.get_by_placeholder("请输入余额", exact=True).fill("23.45")
    await legacy_save(old, "user/update")
    await d.go("user/manage")
    await d.menu(d.row(email), "编辑")
    for key, value in {"balance": "23.45", "commission_balance": "9.87", "u": "0.25", "d": "1.5", "transfer_enable": "137", "expired_at": "2028-06-15T14:35"}.items():
        await expect(d.dialog.locator(f"#field-{key}")).to_have_value(value)
    await d.fill("remarks", "新旧后台交叉编辑")
    await d.save("user/update")
    user = next(r for r in records(await d.api("user/fetch", {"filter": [{"id": "email", "value": email}]})) if r["email"] == email)
    subset(user, {"balance": 23.45, "commission_balance": 9.87, "u": 1024**3 // 4, "d": int(1.5 * 1024**3), "transfer_enable": 137 * 1024**3})
    await d.api("user/destroy", {"id": user["id"]})
    print("PASS coexistence users: balances, uploaded/downloaded/total bytes, minute expiry and remarks", flush=True)


async def editor_read_states(d, trigger, pattern, name):
    await expect(trigger).to_be_visible()
    received, release, finished = asyncio.Event(), asyncio.Event(), asyncio.Event()

    async def hold(route):
        received.set()
        await release.wait()
        await route.continue_()
        finished.set()

    await d.p.route(pattern, hold)
    try:
        await trigger.click()
        await asyncio.wait_for(received.wait(), 10)
        await expect(d.dialog.get_by_text("正在加载…", exact=True)).to_be_visible()
        await expect(d.dialog.locator("form")).to_have_count(0)
        await d.close()
        release.set()
        await asyncio.wait_for(finished.wait(), 10)
        await d.p.wait_for_load_state("networkidle")
        await expect(d.p.get_by_role("dialog")).to_have_count(0)
    finally:
        release.set()
        await d.p.unroute(pattern, hold)

    async def reject(route):
        await route.fulfill(status=422, json={"message": "隔离验收：读取最新记录失败"})

    await d.p.route(pattern, reject)
    try:
        await trigger.click()
        await expect(d.dialog.get_by_role("alert")).to_contain_text("读取最新记录失败")
        await expect(d.dialog.locator("form")).to_have_count(0)
    finally:
        await d.p.unroute(pattern, reject)
    await d.click("重新加载", d.dialog)
    await expect(d.dialog.locator("#field-name")).to_have_value(name)


async def editor_refresh(d, old):
    await d.go("finance/plan")
    trigger = d.row("测试套餐").get_by_role("button", name="编辑 测试套餐", exact=True)
    await editor_read_states(d, trigger, "**/plan/fetch*", "测试套餐")
    await d.close()

    name = d.tag + "已删除套餐"
    await d.api("plan/save", {"name": name, "group_id": 1, "transfer_enable": 1, "prices": {"monthly": 1}})
    await d.p.reload()
    row = d.row(name)
    await expect(row).to_be_visible()
    record = next(r for r in await d.api("plan/fetch") if r["name"] == name)
    await d.api("plan/drop", {"id": record["id"]})
    await d.click("编辑 " + name, row)
    await expect(d.dialog.get_by_role("alert")).to_contain_text("记录已变更或删除")
    await expect(d.dialog.locator("form")).to_have_count(0)
    await d.close()
    print("PASS latest-record editor: immediate loading, cancel without reopening, error/retry and deleted record protection", flush=True)


async def payment_roundtrip(d, old):
    plugin = next(r for r in await d.api("plugin/getPlugins") if r["code"] == "epay")
    token = await d.p.evaluate("sessionStorage.getItem('xboard.next.auth:admin-test')")
    for action, needed in [("install", not plugin["is_installed"]), ("enable", not plugin["is_enabled"])]:
        if needed:
            reply = await d.p.request.post(ORIGIN + "/api/v2/admin-test/plugin/" + action,
                                         headers={"Authorization": token}, data={"code": "epay"})
            assert reply.ok and (await reply.json()).get("status") != "fail", action
    name = d.tag + "支付"
    config = {"url": "https://gateway.invalid", "pid": "coexist", "key": "isolated-test-key", "type": "alipay"}
    await d.api("payment/save", {"name": name, "payment": "EPay", "config": config, "handling_fee_fixed": 123, "handling_fee_percent": 2.5})
    await d.go("config/payment")
    await editor_read_states(d, d.row(name).get_by_role("button", name="编辑", exact=True), "**/payment/fetch*", name)
    await expect(d.dialog.locator("#field-handling_fee_fixed")).to_have_value("1.23")
    # Changing the gateway must keep the current form's draft, not refetch the saved EPay row.
    await d.fill("name", name + "草稿")
    await d.fill("handling_fee_fixed", "6.78")
    await d.dialog.get_by_label("支付接口", exact=True).select_option("BTCPay")
    await expect(d.dialog.locator("#field-name")).to_have_value(name + "草稿")
    await expect(d.dialog.locator("#field-handling_fee_fixed")).to_have_value("6.78")
    await expect(d.dialog.get_by_label("支付接口", exact=True)).to_have_value("BTCPay")
    await d.dialog.get_by_label("支付接口", exact=True).select_option("EPay")
    await expect(d.dialog.locator("#field-name")).to_have_value(name + "草稿")
    await expect(d.dialog.locator("#field-handling_fee_fixed")).to_have_value("6.78")
    await d.close()
    await d.click("编辑", d.row(name))
    await expect(d.dialog.locator("#field-name")).to_have_value(name)
    await expect(d.dialog.locator("#field-handling_fee_fixed")).to_have_value("1.23")
    await d.fill("handling_fee_fixed", "2.34")
    await d.save("payment/save")
    dialog = await legacy_edit(old, "config/payment", name)
    await expect(dialog.locator('input[name="handling_fee_fixed"]')).to_have_value("2.34")
    await dialog.locator('input[name="handling_fee_fixed"]').fill("3.45")
    await legacy_save(old, "payment/save")
    # The new payment list is deliberately still open with its previous data.
    await d.click("编辑", d.row(name))
    await expect(d.dialog.locator("#field-handling_fee_fixed")).to_have_value("3.45")
    await d.fill("handling_fee_percent", "4.5")
    await d.save("payment/save")
    payment = next(r for r in await d.api("payment/fetch") if r["name"] == name)
    subset(payment, {"handling_fee_fixed": 345, "handling_fee_percent": 4.5, "config": config})
    await d.api("payment/drop", {"id": payment["id"]})
    print("PASS coexistence payment: decimal fees, latest channel parameters and values across both UIs", flush=True)


async def main():
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH", "/usr/bin/chromium"), args=["--no-sandbox", "--disable-dev-shm-usage"])
        context = await browser.new_context(viewport={"width": 1440, "height": 1000}, locale="zh-CN", timezone_id="Asia/Shanghai", reduced_motion="reduce")
        await context.add_init_script("localStorage.setItem('i18nextLng','zh-CN')")
        p = await context.new_page()
        p.set_default_timeout(30000)
        await p.goto(ORIGIN + "/admin-test?admin_ui=next", timeout=60000)
        assert "Xboard 隔离验收" in await p.content(), "Refusing writes outside the disposable fixture"
        await p.locator("#login-email").fill("admin@admin-test.invalid")
        await p.locator("#login-password").fill(PASSWORD)
        await p.get_by_role("button", name="登录", exact=True).click()
        await expect(p.locator(".sidebar")).to_be_visible()
        d = Desk(p, ORIGIN)
        old = await context.new_page()
        old.set_default_timeout(30000)
        await legacy_go(old, "finance/plan")
        await old.locator('input[type="password"]').wait_for()
        await old.locator("input").first.fill("admin@admin-test.invalid")
        await old.locator('input[type="password"]').fill(PASSWORD)
        await old.locator('input[type="password"]').press("Enter")
        await expect(old.locator('input[type="password"]')).to_have_count(0)
        try:
            cases = {"editor": editor_refresh, "plans": plan_roundtrip, "nodes": node_roundtrips, "settings": settings_roundtrip,
                     "coupons": coupon_roundtrips, "content": content_roundtrips, "users": user_roundtrip,
                     "payments": payment_roundtrip, "entry": entry_checks}
            selected = os.environ.get("COEXISTENCE_CASES", ",".join(cases)).split(",")
            failures = []
            for case in selected:
                print("RUN coexistence", case, flush=True)
                try:
                    await cases[case](d, old)
                except Exception:
                    failures.append(case)
                    traceback.print_exc()
                    output = Path(os.environ.get("ADMIN_TEST_OUTPUT", "/tmp/xboard-admin-qa"))
                    output.mkdir(parents=True, exist_ok=True)
                    for name, page in [("next", p), ("legacy", old)]:
                        await page.screenshot(path=str(output / f"coexistence-{case}-{name}-failure.png"), full_page=True)
                        (output / f"coexistence-{case}-{name}-failure.txt").write_text(await page.locator("body").inner_text())
                        await page.keyboard.press("Escape")
            assert not failures, f"Coexistence failures: {', '.join(failures)}"
        except Exception:
            output = Path(os.environ.get("ADMIN_TEST_OUTPUT", "/tmp/xboard-admin-qa"))
            output.mkdir(parents=True, exist_ok=True)
            for name, page in [("next", p), ("legacy", old)]:
                await page.screenshot(path=str(output / f"coexistence-{name}-failure.png"), full_page=True)
                (output / f"coexistence-{name}-failure.txt").write_text(await page.locator("body").inner_text())
            raise
        finally:
            await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
