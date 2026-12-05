const queueNames: Record<string, string> = {
    traffic_fetch: "流量记账", stat: "流量统计", order_handle: "订单处理",
    send_email: "邮件发送", send_email_mass: "批量邮件", send_telegram: "消息通知",
    node_sync: "节点同步", user_alive_sync: "在线设备同步", default: "其他任务",
};
export const queueName = (name: string) => queueNames[name] || name;
export function dashboardDate(daysAgo = 0, timezone = "Asia/Shanghai", now = new Date()) {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(now);
    const part = (type: string) => parts.find(p => p.type === type)!.value;
    const day = new Date(`${part("year")}-${part("month")}-${part("day")}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() - daysAgo);
    return day.toISOString().slice(0, 10);
}
export function duration(seconds: unknown) {
    if (seconds === null || seconds === undefined) return "—";
    const value = Math.max(0, Math.floor(Number(seconds)));
    if (value < 60) return `${value} 秒`;
    if (value < 3600) return `${Math.floor(value / 60)} 分 ${value % 60} 秒`;
    return `${Math.floor(value / 3600)} 小时 ${Math.floor(value % 3600 / 60)} 分`;
}
export function retention(minutes: unknown) {
    const n = Number(minutes || 0);
    return n >= 1440 && n % 1440 === 0 ? `${n / 1440} 天` : n >= 60 ? `${n / 60} 小时` : `${n} 分钟`;
}
