import type { Field } from "../lib/types";

export type FormLayout = "default" | "simple" | "plan" | "node" | "content" | "user" | "coupon" | "gift" | "settings";
const fieldOrder: Record<string, string[]> = {
    plans: ["name", "tags", "group_id", "transfer_enable", "speed_limit", "device_limit", "capacity_limit", "reset_traffic_method", "prices.*", "content", "force_update"],
    nodes: ["type", "name", "rate", "rate_time_enable", "rate_time_ranges", "transfer_enable", "tags", "group_ids", "host", "port", "server_port", "protocol_settings.*", "cert_config.*", "parent_id", "route_ids", "machine_id", "enabled", "custom_outbounds", "custom_routes", "__protocol_extra"],
    notices: ["title", "content", "img_url", "tags", "show", "popup"],
    knowledge: ["title", "category", "language", "show", "body"],
    users: ["email", "invite_user_email", "password", "balance", "commission_balance", "u", "d", "transfer_enable", "expired_at", "plan_id", "banned", "commission_type", "commission_rate", "discount", "speed_limit", "device_limit", "remarks", "is_admin", "is_staff"],
    "user-create": ["__mode", "email_prefix", "email_suffix", "password", "expired_at", "plan_id", "generate_count", "download_csv"],
    coupons: ["name", "generate_count", "code", "type", "value", "started_at", "ended_at", "limit_use", "limit_use_with_user", "limit_period", "limit_plan_ids"],
    machines: ["name", "remarks", "enabled"],
    routes: ["remarks", "match", "action", "action_value"],
};
const layouts: Record<string, FormLayout> = {
    plans: "plan", nodes: "node", notices: "content", knowledge: "content",
    users: "user", "user-create": "default", coupons: "coupon",
    machines: "simple", groups: "simple", routes: "simple", "gift-templates": "gift",
};
export function editorLayout(id: string, creating = false): FormLayout {
    return layouts[creating && id === "users" ? "user-create" : id] || "default";
}
function ordered(fields: Field[], keys: string[]): Field[] {
    const rank = (key: string) => {
        const i = keys.findIndex((k) => k.endsWith(".*") ? key.startsWith(k.slice(0, -1)) : key === k);
        return i < 0 ? keys.length : i;
    };
    return [...fields].sort((a, b) => rank(a.key) - rank(b.key));
}
/** Presentation only: retain every key, validator, default and visibility rule. */
export function editorFields(id: string, fields: Field[], creating = false): Field[] {
    const profile = creating && id === "users" ? "user-create" : id;
    return ordered(fields, fieldOrder[profile] || []).map((field) => {
        const f = { ...field };
        if (["notices", "knowledge", "machines", "groups", "routes", "coupons", "user-create"].includes(profile)) f.group = "基本信息";
        if (profile === "nodes") {
            const labels: Record<string, string> = {
                rate: "基础倍率", transfer_enable: "流量限制 (GB)", code: "自定义节点ID（选填）",
                host: "节点地址", server_port: "服务端口", tags: "节点标签", parent_id: "父级节点",
                route_ids: "路由组", machine_id: "绑定服务器", rate_time_enable: "动态倍率",
                "protocol_settings.tls": "安全性", "protocol_settings.network": "传输协议",
            };
            f.label = labels[f.key] || f.label;
            if (f.key === "machine_id") f.options = [{ value: "", label: "独立部署" }, ...(f.options || [])];
            if (f.key === "protocol_settings.flow") f.hint = undefined;
            if (f.key === "rate_time_enable") f.hint = "按时间段调整流量倍率";
            if (["parent_id", "route_ids", "machine_id", "enabled"].includes(f.key)) f.group = "关联设置";
            else if (["__protocol_extra", "custom_outbounds", "custom_routes", "ips", "excludes", "code", "spectific_key"].includes(f.key)) f.group = "扩展参数";
            else if (!f.key.startsWith("protocol_settings.") && !f.key.startsWith("cert_config.")) f.group = "基本信息";
        }
        if (profile === "users") {
            f.group = "基本信息";
            f.span = ["balance", "commission_balance", "u", "d", "speed_limit", "device_limit"].includes(f.key) ? 1 : 2;
        }
        if (profile === "notices" && ["title", "img_url"].includes(f.key)) f.span = 2;
        if (profile === "nodes" && ["type", "rate_time_enable", "transfer_enable", "host", "tags", "group_ids", "parent_id", "route_ids", "machine_id"].includes(f.key)) f.span = 2;
        if (profile === "coupons" && ["name", "generate_count", "code"].includes(f.key)) f.span = 2;
        if (profile === "user-create" && ["__mode", "password", "generate_count"].includes(f.key)) f.span = 2;
        if (["plans", "knowledge", "coupons"].includes(profile) && ["tags", "limit_period", "limit_plan_ids"].includes(f.key)) f.span = 1;
        if (profile === "plans" && ["prices.onetime", "prices.reset_traffic"].includes(f.key)) {
            f.label = f.key === "prices.onetime" ? "流量包（元）" : "重置包（元）";
            f.hint = f.key === "prices.onetime" ? "一次性流量包，无时间限制" : "重置当前周期流量";
        }
        return f;
    });
}
export const settingsNavigation = [
    ["site", "", "站点设置", "配置站点名称、访问地址与注册试用。"],
    ["safe", "/safe", "安全设置", "配置后台访问、注册验证与登录保护。"],
    ["subscribe", "/subscribe", "订阅设置", "配置套餐购买、流量重置与订阅内容。"],
    ["invite", "/invite", "邀请与佣金", "配置邀请奖励、返佣比例与提现规则。"],
    ["server", "/server", "节点通信", "配置节点通信、上报间隔与设备限制。"],
    ["email", "/email", "邮件服务", "配置邮件发送服务与邮件模板。"],
    ["telegram", "/telegram", "Telegram", "配置机器人与通知服务。"],
    ["app", "/app", "客户端版本", "配置各平台客户端版本与下载地址。"],
    ["frontend", "/frontend", "用户端外观", "配置用户端主题与默认管理界面。"],
    ["subscribe_template", "/subscribe-template", "订阅模板", "编辑各客户端的订阅配置模板。"],
] as const;
const settingsOrder: Record<string, string[]> = {
    site: ["app_name", "app_description", "app_url", "nav_url", "force_https", "logo", "subscribe_url", "try_out_plan_id", "try_out_hour", "tos_url", "currency", "currency_symbol", "ticket_must_wait_reply", "stop_register"],
    safe: ["secure_path", "email_verify", "email_whitelist_enable", "email_whitelist_suffix", "email_gmail_limit_enable", "register_limit_by_ip_enable", "register_limit_count", "register_limit_expire", "password_limit_enable", "password_limit_count", "password_limit_expire", "captcha_enable", "captcha_type"],
    subscribe: ["traffic_billing_factor", "plan_change_enable", "reset_traffic_method", "surplus_enable", "new_order_event_id", "renew_order_event_id", "change_order_event_id", "show_info_to_server_enable", "show_protocol_to_server_enable", "default_remind_expire", "default_remind_traffic", "subscribe_path"],
    server: ["server_token", "server_pull_interval", "server_push_interval", "device_limit_mode", "server_ws_enable", "server_ws_url"],
    email: ["email_host", "email_port", "email_encryption", "email_username", "email_password", "email_from_address", "email_from_name"],
    app: ["windows_version", "windows_download_url", "macos_version", "macos_download_url", "android_version", "android_download_url"],
};
const settingHints: Record<string, string> = {
    app_name: "显示在站点标题及需要站点名称的位置。",
    app_url: "站点的完整访问地址，用于登录等业务链接。",
    nav_url: "邮件中的导航地址，模板变量为 {{nav_url}}。",
    logo: "填写站点标志图片的 URL。",
    force_https: "站点尚未使用 HTTPS，且 CDN 或反代未强制 HTTPS 时可开启。",
    subscribe_url: "多个订阅地址用逗号分隔；留空使用站点网址。",
    try_out_plan_id: "新用户注册后获得的试用套餐。",
    reset_traffic_method: "设置周期流量的默认重置规则。",
    server_pull_interval: "节点获取配置与用户信息的间隔，单位为秒。",
    server_push_interval: "节点上报流量与状态的间隔，单位为秒。",
};
export function settingFields(group: string, fields: Field[]): Field[] {
    return ordered(fields, settingsOrder[group] || []).map((f) => ({
        ...f,
        kind: f.kind === "visibility" ? "boolean" : f.kind,
        hint: f.hint || settingHints[f.key],
        ...(f.key === "subscribe_url" ? { kind: "textarea" as const } : {}),
    }));
}
