import { ProtocolBadge } from "./NodeProtocol";
import { canReviewCommission } from "../lib/orders";
import { Copy as CopyIcon, Check } from "lucide-react";
import type { Row, Column } from "../lib/types";
import { get, bytes, money, time } from "../lib/utils";
import VisibilitySwitch from "../components/VisibilitySwitch";
import { Value } from "../components/Value";
import { copyText } from "../components/DataView";
import { Button } from "../components/ui/button";
import { useState } from "react";
import { loadMetrics, machineState } from "../lib/metrics";
import { commissionStatusTones, giftStatusTones, machineStatusTones } from "../lib/status";
import { Status } from "../components/Status";
export { Status } from "../components/Status";
export { machineState } from "../lib/metrics";
export function Copy({ value }: { value: any }) {
    const [state, setState] = useState("");
    return value ? (
        <Button
            size="icon"
            variant="ghost"
            aria-label={state || "复制"}
            onClick={async () => {
                try {
                    await copyText(String(value));
                    setState("已复制");
                } catch {
                    setState("复制失败，请手动选择文本");
                }
            }}
        >
            {state === "已复制" ? <Check size={14} /> : <CopyIcon size={14} />}
        </Button>
    ) : null;
}
export function Switch({
    value,
    onChange,
    label,
    disabled = false,
    pending = false,
}: {
    value: any;
    disabled?: boolean;
    pending?: boolean;
    onChange: () => void;
    label: string;
}) {
    const checked = Number(value) === 1;
    return (
        <button
            disabled={disabled}
            aria-busy={pending || undefined}
            aria-disabled={pending || undefined}
            className={`toggle ${checked ? "on" : ""}`}
            role="switch"
            aria-checked={checked}
            aria-label={label}
            onClick={pending ? undefined : onChange}
        >
            <span />
        </button>
    );
}
export function Load({ data, detail }: { data: Row; detail?: () => void }) {
    const s = loadMetrics(data || {});
    const metrics = [
        ["CPU", s.cpu],
        [
            "内存",
            s.mem_total ? (Number(s.mem_used) / s.mem_total) * 100 : undefined,
        ],
        [
            "磁盘",
            s.disk_total
                ? (Number(s.disk_used) / s.disk_total) * 100
                : undefined,
        ],
    ] as const;
    const Container = detail ? "button" : "div";
    return (
        <Container className="load-cell" onClick={detail}>
            {metrics.some(([, v]) => v != null) ? (
                metrics.map(([label, v]) => (
                    <span key={label}>
                        {label}
                        <i>
                            <b
                                style={{
                                    width: `${Math.min(100, Number(v) || 0)}%`,
                                }}
                            />
                        </i>
                        {v == null ? "—" : `${Number(v).toFixed(1)}%`}
                    </span>
                ))
            ) : (
                <span className="muted">暂无负载数据</span>
            )}
            {s.updated_at != null && (
                <small title={`最近采样：${time(s.updated_at)}${Date.now() / 1000 - s.updated_at >= 300 ? "（超过 5 分钟未更新）" : ""}`}>
                    最近采样：{time(s.updated_at)}
                    {Date.now() / 1000 - s.updated_at >= 300 &&
                        "（超过 5 分钟未更新）"}
                </small>
            )}
        </Container>
    );
}
export function Reward({ value }: { value: Row }) {
    const r = value || {};
    return (
        <div className="cell-stack">
            {r.balance > 0 && <span>余额 {money(r.balance)}</span>}
            {r.transfer_enable > 0 && (
                <span>流量 {bytes(r.transfer_enable)}</span>
            )}
            {r.expire_days > 0 && <span>有效期 +{r.expire_days} 天</span>}
            {r.device_limit > 0 && <span>设备数 +{r.device_limit}</span>}
            {r.plan_id && (
                <span>
                    套餐 #{r.plan_id} · {r.plan_validity_days || "默认"} 天
                </span>
            )}
            {r.reset_package && <span>重置当月流量</span>}
            {r.random_rewards?.length > 0 && (
                <span>随机奖励池 · {r.random_rewards.length} 项</span>
            )}
        </div>
    );
}
export function Cell({
    id,
    row: r,
    column: c,
    onDetail,
    onAction,
    onToggle,
    togglePending,
    groups = [],
    machines = [],
}: {
    id: string;
    row: Row;
    column: Column;
    onDetail: (r: Row) => void;
    onAction: (name: string, r: Row) => void;
    onToggle: (r: Row, key: string, value?: 0 | 1) => void;
    togglePending: boolean;
    groups?: Row[];
    machines?: Row[];
}) {
    const v = get(r, c.key),
        k = c.key;
    if (
        (k === "show" &&
            ["plans", "nodes", "notices", "knowledge"].includes(id)) ||
        (id === "notices" && k === "popup")
    )
        return (
            <VisibilitySwitch
                visible={Number(v) === 1}
                label={`${id === "nodes" ? "订阅中显示" : c.label} ${r.name || r.title || r.id}`}
                pending={togglePending}
                onChange={() => onToggle(r, k)}
            />
        );
    if (
        (id === "plans" && ["sell", "renew"].includes(k)) ||
        (id === "coupons" && k === "show") ||
        (id === "payments" && k === "enable")
    )
        return (
            <Switch
                value={v}
                label={`${c.label} ${r.name || r.title || r.id}`}
                pending={togglePending}
                onChange={() => onToggle(r, k)}
            />
        );
    if (id === "users") {
        if (k === "email")
            return (
                <div className="cell-stack">
                    <div className="cell-line user-email">
                        <span
                            className={`status-dot ${Number(r.online_count) > 0 ? "green" : "gray"}`}
                            title={
                                Number(r.online_count) > 0
                                    ? "当前在线"
                                    : "当前离线"
                            }
                        />
                        <Button variant="ghost"
                            className="text-link"
                            onClick={() => onDetail(r)}
                        >
                            {v}
                        </Button>
                        <Copy value={v} />
                    </div>
                </div>
            );
        if (k === "banned")
            return (
                <Status tone={Number(v) === 1 ? "red" : "blue"}>
                    {Number(v) === 1 ? "封禁" : "正常"}
                </Status>
            );
        if (k === "expired_at") {
            const state = v == null ? "permanent" : Number(v) * 1000 <= Date.now() ? "expired" : "active";
            const label = { permanent: "长期有效", expired: "已到期", active: "未到期" }[state];
            const value = v == null ? "长期有效" : time(v);
            return (
                <span className={`expiry-${state}`} title={label} aria-label={`${label}：${value}`}>
                    {value}
                </span>
            );
        }
        if (k === "online_count")
            return (
                <span
                    title={
                        r.device_limit
                            ? `最多可同时在线 ${r.device_limit} 台设备`
                            : "无设备数限制"
                    }
                >
                    {v || 0}
                    {r.device_limit ? ` / ${r.device_limit}` : ""}
                </span>
            );
        if (k === "total_used") {
            const used = Number(v ?? Number(r.u || 0) + Number(r.d || 0));
            const quota = Number(r.transfer_enable || 0);
            const percent = quota > 0 ? (used / quota) * 100 : used > 0 ? null : 0;
            const level = used > 0 && used >= quota ? "exceeded" : Number(percent) >= 90 ? "near-limit" : "normal";
            return (
                <div className="user-traffic" data-level={level}>
                    <div className="user-traffic-values">
                        <span>{bytes(used)}</span>
                        <span className="muted"> / {bytes(quota)}</span>
                    </div>
                    <div className="user-traffic-meter">
                        <progress
                            max={100}
                            value={Math.min(percent ?? 100, 100)}
                            aria-label="流量使用进度"
                            aria-valuetext={`已用 ${bytes(used)}，总流量 ${bytes(quota)}`}
                        />
                        <small>{percent === null ? "超额" : percent > 0 && percent < 0.1 ? "<0.1%" : `${percent.toLocaleString("zh-CN", { maximumFractionDigits: 1 })}%`}</small>
                    </div>
                </div>
            );
        }
    }
    if (id === "plans") {
        if (k === "name")
            return (
                <div className="cell-stack">
                    <Button variant="ghost"
                        className="text-link"
                        onClick={() => onAction("edit", r)}
                    >
                        {v}
                    </Button>
                    <small>
                        {r.transfer_enable} GB ·{" "}
                        {r.speed_limit ? `${r.speed_limit} Mbps` : "不限速"}
                    </small>
                </div>
            );
        if (k === "prices") {
            const prices = Object.entries(r.prices || {}).filter(
                ([, price]) => Number(price) > 0,
            );
            return prices.length ? (
                <div className="price-list">
                    {prices.map(([period, price]) => (
                        <span key={period}>
                            {(
                                {
                                    monthly: "月付",
                                    quarterly: "季付",
                                    half_yearly: "半年付",
                                    yearly: "年付",
                                    two_yearly: "两年付",
                                    three_yearly: "三年付",
                                    onetime: "流量包",
                                    reset_traffic: "重置包",
                                } as Row
                            )[period] || period}{" "}
                            ¥{Number(price).toFixed(2)}
                        </span>
                    ))}
                </div>
            ) : (
                "—"
            );
        }
        if (k === "users_count")
            return (
                <span
                    title={`活跃率 ${r.users_count ? Math.round((r.active_users_count / r.users_count) * 100) : 0}%`}
                >
                    总用户 {r.users_count || 0} / 有效{" "}
                    {r.active_users_count || 0}
                </span>
            );
    }
    if (id === "orders") {
        if (k === "trade_no")
            return (
                <Button variant="ghost" className="text-link" onClick={() => onDetail(r)}>
                    {v}
                </Button>
            );
        if (k === "commission_status") {
            if (!Number(r.commission_balance) || !c.options?.[String(v)])
                return "—";
            const badge = (
                <Status tone={commissionStatusTones[String(v)]}>
                    {c.options[String(v)]}
                </Status>
            );
            return canReviewCommission(r) ? (
                <button
                    onClick={() => onAction("commission", r)}
                    aria-label={`审核佣金 ${r.trade_no}`}
                >
                    {badge}
                </button>
            ) : (
                badge
            );
        }
    }
    if (id === "coupons") {
        if (k === "type")
            return (
                <Status>
                    {Number(r.type) === 1
                        ? `按金额优惠 · ${money(r.value)}`
                        : `按比例优惠 · ${r.value}%`}
                </Status>
            );
        if (k === "limit_use" || k === "limit_use_with_user")
            return <span>{v == null ? "无限次" : v}</span>;
        if (k === "ended_at") {
            const now = Date.now() / 1000;
            return (
                <span
                    title={`开始时间 ${time(r.started_at)}\n结束时间 ${time(r.ended_at)}`}
                    className={r.ended_at < now ? "error" : ""}
                >
                    {r.ended_at < now
                        ? `已过期${Math.ceil((now - r.ended_at) / 86400)}天`
                        : r.started_at > now
                          ? `${Math.ceil((r.started_at - now) / 86400)}天后开始`
                          : `剩余${Math.ceil((r.ended_at - now) / 86400)}天`}
                </span>
            );
        }
    }
    if (id === "tickets") {
        if (k === "subject")
            return (
                <Button variant="ghost" className="text-link" onClick={() => onDetail(r)}>
                    {v}
                </Button>
            );
        if (k === "status")
            return (
                <Status
                    tone={
                        Number(r.status) === 1
                            ? "gray"
                            : Number(r.reply_status) === 0
                              ? "orange"
                              : "green"
                    }
                >
                    {Number(r.status) === 1
                        ? "已关闭"
                        : Number(r.reply_status) === 0
                          ? "待回复"
                          : "已回复"}
                </Status>
            );
        if (k === "level")
            return (
                <Status
                    tone={Number(v) === 2 ? "red" : Number(v) === 1 ? "orange" : "neutral"}
                >{`${c.options?.[String(v)] || "低"}优先`}</Status>
            );
    }
    if (id === "nodes") {
        if (k === "name")
            return (
                <div className="cell-line node-name-cell">
                    <button
                        onClick={() => onAction("load", r)}
                        aria-label="节点运行状态"
                    >
                        <span
                            className={`status-dot ${!r.enabled ? "gray" : Number(r.available_status) === 2 ? "green" : Number(r.available_status) === 1 ? "orange" : "red"}`}
                            title={
                                !r.enabled ? "节点停用" : ["未运行", "无人使用或异常", "运行正常"][
                                    Number(r.available_status) || 0
                                ]
                            }
                        />
                    </button>
                    <Button variant="ghost"
                        className="text-link"
                        onClick={() => onAction("edit", r)}
                    >
                        {r.name}
                    </Button>
                    <ProtocolBadge type={r.type} />
                    {Boolean(r.parent_id) && <small>子节点</small>}
                </div>
            );
        if (k === "host")
            return (
                <div className="cell-stack">
                    <div className="cell-line">
                        {r.host}:{r.port}
                        <Copy value={`${r.host}:${r.port}`} />
                    </div>
                    {String(r.server_port) !== String(r.port) && (
                        <small>内部端口: {r.server_port}</small>
                    )}
                </div>
            );
        if (k === "machine_id") {
            const machine = machines.find((m) => Number(m.id) === Number(v)) ?? r.machine;
            return v ? (
                <div className="cell-line node-machine-cell">
                    <Button variant="ghost"
                        className="text-link"
                        onClick={() => onAction("machine", r)}
                    >
                        {machine?.name || r.machine?.name || `服务器 #${v}`}
                    </Button>
                    <Status tone={!r.enabled ? "gray" : machine ? machineStatusTones[machineState(machine)] : "neutral"}>
                        {!r.enabled
                            ? "停用"
                            : machine
                              ? (
                                    {
                                        online: "在线",
                                        offline: "离线",
                                        inactive: "未激活",
                                        never: "从未上报",
                                    } as Row
                                )[machineState(machine)]
                              : "托管"}
                    </Status>
                </div>
            ) : (
                <div className="cell-line node-machine-cell">
                    <span>
                        <Status>独立部署</Status>
                    </span>
                    {!r.enabled && <Status tone="gray">停用</Status>}
                </div>
            );
        }
        if (k === "group_ids")
            return (
                <div className="tags">
                    {(v || []).map((id: any) => (
                        <Status key={id}>
                            {groups.find((g) => String(g.id) === String(id))
                                ?.name || id}
                        </Status>
                    ))}
                </div>
            );
        if (k === "traffic") {
            const used = Number(r.u || 0) + Number(r.d || 0);
            return (
                <div className="cell-stack">
                    <span>
                        {bytes(used)} /{" "}
                        {r.transfer_enable
                            ? bytes(r.transfer_enable)
                            : "无限制"}
                    </span>
                    {r.transfer_enable > 0 && (
                        <progress max={r.transfer_enable} value={used} />
                    )}
                </div>
            );
        }
    }
    if (id === "machines") {
        if (k === "name")
            return (
                <div className="cell-stack">
                    <Button variant="ghost" className="text-link" onClick={() => onDetail(r)}>
                        {v}
                    </Button>
                    <small>{r.notes}</small>
                </div>
            );
        if (k === "status") {
            const status = machineState(r);
            return (
                <Status tone={machineStatusTones[status]}>
                    {
                        {
                            online: "在线",
                            offline: "离线",
                            inactive: "已禁用",
                            never: "从未上报",
                        }[status]
                    }
                </Status>
            );
        }
        if (k === "load_status")
            return <Load data={v} detail={() => onDetail(r)} />;
        if (k === "servers_count")
            return (
                <Button variant="ghost" className="text-link" onClick={() => onDetail(r)}>
                    {v || 0} {v ? "已承载节点" : "暂无承载"}
                </Button>
            );
    }
    if (id === "gift-templates" && k === "rewards") return <Reward value={v} />;
    if (id === "gift-codes") {
        if (k === "code")
            return (
                <div className="cell-line">
                    {v}
                    <Copy value={v} />
                </div>
            );
        if (k === "status")
            return (
                <div className="cell-line">
                    <Button variant="ghost"
                        className="text-link"
                        aria-label={`修改兑换码状态 ${r.id}`}
                        onClick={() => onAction("code-status", r)}
                    >
                        <Status
                            tone={giftStatusTones[String(v)]}
                        >
                            {["未使用", "已使用", "已过期", "已禁用"][v] || v}
                        </Status>
                    </Button>
                    {[0, 3].includes(Number(v)) && (
                        <Switch
                            value={Number(v) === 0}
                            label={`启用兑换码 ${r.id}`}
                            pending={togglePending}
                            onChange={() =>
                                onToggle(r, "status", Number(v) === 3 ? 1 : 0)
                            }
                        />
                    )}
                </div>
            );
    }
    if (k === "code")
        return (
            <div className="cell-line">
                {v}
                <Copy value={v} />
            </div>
        );
    return <Value value={v} column={c} />;
}
