import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
    RefreshCw,
    ArrowDownToLine,
    BarChart3,
    Bell,
    Download,
    MessagesSquare,
    Upload,
    Users,
    Server,
    Activity,
    TrendingUp,
    TrendingDown,
    ArrowUp,
    ArrowDown,
} from "lucide-react";
import {
    AreaChart,
    Area,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    Legend,
} from "recharts";
import { request } from "../lib/api";
import { money, bytes, rowsOf, errorMessage } from "../lib/utils";
import { Loading, ErrorState, Empty } from "../components/Feedback";
import { Button } from "../components/ui/button";
import { Dialog } from "../components/ui/dialog";
import { DataTable, Pagination } from "../components/DataTable";
import { DataView } from "../components/DataView";
import type { Row } from "../lib/types";
import { trafficRankRange } from "../lib/trafficRank";
import { dashboardDate as date, queueName, duration, retention } from "../lib/dashboard";
const amountAxis = new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    maximumFractionDigits: 4,
});

function Range({
    days,
    setDays,
    start,
    setStart,
    end,
    setEnd,
    rank = false,
    timezone,
}: {
    days: number;
    setDays: (n: number) => void;
    start: string;
    setStart: (s: string) => void;
    end: string;
    setEnd: (s: string) => void;
    rank?: boolean;
    timezone: string;
}) {
    return (
        <div className="range-control">
            <select
                aria-label={rank ? "排行时间范围" : "收入时间范围"}
                value={days}
                onChange={(e) => {
                    const n = Number(e.target.value);
                    setDays(n);
                    if (n >= 0) {
                        setStart(date(n === 0 ? 0 : n - 1, timezone));
                        setEnd(date(0, timezone));
                    }
                }}
            >
                {(rank ? [0, 7, 30] : [7, 30, 90, 180, 365]).map((n) => (
                    <option key={n} value={n}>
                        {n === 0 ? "今天" : `最近 ${n} 天`}
                    </option>
                ))}
                <option value={-1}>自定义</option>
            </select>
            {days === -1 && (
                <>
                    <input
                        aria-label="开始日期"
                        type="date"
                        max={end}
                        value={start}
                        onChange={(e) => setStart(e.target.value)}
                    />
                    <span>至</span>
                    <input
                        aria-label="结束日期"
                        type="date"
                        min={start}
                        value={end}
                        onChange={(e) => setEnd(e.target.value)}
                    />
                </>
            )}
        </div>
    );
}
function Income({ timezone }: { timezone: string }) {
    const [days, setDays] = useState(30),
        [customStart, setStart] = useState(date(29, timezone)),
        [customEnd, setEnd] = useState(date(0, timezone)),
        [showAmount, setShowAmount] = useState(true);
    const start = days >= 0 ? date(days - 1, timezone) : customStart;
    const end = days >= 0 ? date(0, timezone) : customEnd;
    const validRange = Boolean(start && end && start <= end);
    const q = useQuery({
        queryKey: ["dashboard-income", start, end],
        queryFn: () =>
            request("stat/getOrder", { start_date: start, end_date: end }),
        enabled: validRange,
        refetchInterval: 60000,
    });
    const s = q.data?.data?.summary || {},
        rows = (q.data?.data?.list || [])
            .map((r: Row) => ({
                ...r,
                income: showAmount ? r.paid_total / 100 : r.paid_count,
                commission: showAmount
                    ? r.commission_total / 100
                    : r.commission_count,
            }))
            .sort((a: Row, b: Row) => a.date.localeCompare(b.date));
    return (
        <section className="panel dashboard-income">
            <header className="section-header income-header">
                <div>
                    <h2>收入概览</h2>
                    <small className="muted">按付款日期统计，保留历史日报</small>
                    {validRange && (
                        <p className="tabular">
                            {start} 至 {end}
                        </p>
                    )}
                </div>
                <div className="income-controls">
                    <Range
                        {...{ days, setDays, start, setStart, end, setEnd, timezone }}
                    />
                    <div
                        className="income-mode"
                        role="group"
                        aria-label="统计单位"
                    >
                        <button
                            type="button"
                            aria-pressed={showAmount}
                            onClick={() => setShowAmount(true)}
                        >
                            金额
                        </button>
                        <button
                            type="button"
                            aria-pressed={!showAmount}
                            onClick={() => setShowAmount(false)}
                        >
                            数量
                        </button>
                    </div>
                </div>
            </header>
            <div className="chart-body">
                {!validRange ? (
                    <ErrorState message="请选择有效的开始和结束日期" />
                ) : q.isPending ? (
                    <Loading />
                ) : q.isError ? (
                    <ErrorState message={errorMessage(q.error)} />
                ) : (
                    <>
                        <div className="income-summary">
                            <div>
                                <small>总收入</small>
                                <strong>{money(s.paid_total)}</strong>
                                <small>共 {s.paid_count || 0} 笔交易</small>
                                <small>
                                    平均订单金额: {money(s.avg_paid_amount)}
                                </small>
                            </div>
                            <div>
                                <small>总佣金</small>
                                <strong>{money(s.commission_total)}</strong>
                                <small>
                                    共 {s.commission_count || 0} 笔发放
                                </small>
                                <small>
                                    佣金比例:{" "}
                                    {s.paid_total
                                        ? (
                                              (s.commission_total /
                                                  s.paid_total) *
                                              100
                                          ).toFixed(1)
                                        : 0}
                                    %
                                </small>
                            </div>
                        </div>
                        {rows.length === 0 ? (
                            <Empty text="当前时段暂无交易记录" hint={null} />
                        ) : (
                            <div className="income-chart">
                                <ResponsiveContainer width="100%" height="100%">
                                    <AreaChart data={rows}>
                                        <CartesianGrid
                                            strokeDasharray="3 4"
                                            vertical={false}
                                            stroke="var(--border)"
                                        />
                                        <XAxis
                                            dataKey="date"
                                            tickFormatter={(value: string) =>
                                                value.slice(5)
                                            }
                                            tickLine={false}
                                            axisLine={false}
                                            tick={{
                                                fill: "var(--muted)",
                                                fontSize: 11,
                                            }}
                                            minTickGap={20}
                                        />
                                        <YAxis
                                            width="auto"
                                            allowDecimals={showAmount}
                                            tickFormatter={
                                                showAmount
                                                    ? amountAxis.format
                                                    : undefined
                                            }
                                            tickLine={false}
                                            axisLine={false}
                                            tick={{
                                                fill: "var(--muted)",
                                                fontSize: 11,
                                            }}
                                        />
                                        <Tooltip
                                            contentStyle={{
                                                backgroundColor:
                                                    "var(--surface)",
                                                border: "1px solid var(--border)",
                                                borderRadius: 8,
                                            }}
                                            labelStyle={{
                                                color: "var(--text)",
                                            }}
                                            formatter={(value) =>
                                                showAmount
                                                    ? money(Number(value) * 100)
                                                    : value
                                            }
                                        />
                                        <Legend />
                                        <Area
                                            type="monotone"
                                            name={
                                                showAmount
                                                    ? "订单金额 (元)"
                                                    : "订单数量"
                                            }
                                            dataKey="income"
                                            stroke="var(--chart-income)"
                                            strokeWidth={2}
                                            fill="var(--chart-income)"
                                            fillOpacity={0.14}
                                        />
                                        <Area
                                            type="monotone"
                                            name={
                                                showAmount
                                                    ? "佣金金额 (元)"
                                                    : "佣金数量"
                                            }
                                            dataKey="commission"
                                            stroke="var(--chart-commission)"
                                            strokeWidth={2}
                                            fill="var(--chart-commission)"
                                            fillOpacity={0.1}
                                        />
                                    </AreaChart>
                                </ResponsiveContainer>
                            </div>
                        )}
                    </>
                )}
            </div>
        </section>
    );
}
function TrafficRank({ type, timezone }: { type: "node" | "user"; timezone: string }) {
    const [days, setDays] = useState(0),
        [customStart, setStart] = useState(date(0, timezone)),
        [customEnd, setEnd] = useState(date(0, timezone));
    const start = days >= 0 ? date(Math.max(0, days - 1), timezone) : customStart;
    const end = days >= 0 ? date(0, timezone) : customEnd;
    const q = useQuery({
        queryKey: ["dashboard-rank", type, start, end],
        queryFn: () =>
            request("stat/getTrafficRank", {
                type,
                ...trafficRankRange(start, end),
            }),
        enabled: !!start && !!end && start <= end,
        refetchInterval: 60000,
    });
    const comparison = start === end
        ? start === date(0, timezone) ? "较昨日" : "较前一日"
        : "较上期";
    return (
        <section className="panel">
            <header className="section-header">
                <h2>{type === "node" ? "节点流量排行" : "用户流量排行"}<span className="rank-basis">{type === "node" ? "原始流量" : "计费流量"}</span></h2>
                <Range
                    {...{ days, setDays, start, setStart, end, setEnd, timezone }}
                    rank
                />
            </header>
            {q.isPending ? (
                <Loading />
            ) : q.isError ? (
                <ErrorState message={errorMessage(q.error)} />
            ) : !rowsOf(q.data).length ? (
                <Empty text="当前时段暂无流量数据" hint={null} />
            ) : (
                <div className="rank-list">
                    {rowsOf(q.data).map((r, i) => {
                        const comparable = Number(r.previousValue) > 0 && Number.isFinite(Number(r.change));
                        const change = Number(r.change);
                        const changeText = !comparable ? "无对比" : change === 0 ? "持平" : `${Math.abs(change).toFixed(1)}%`;
                        return (
                            <div
                                key={r.id}
                                title={`本期: ${bytes(r.value)}\n上期: ${bytes(r.previousValue)}\n${comparison}: ${comparable ? `${change}%` : "上期无流量，暂无对比"}`}
                            >
                                <span className="rank-number">{i + 1}</span>
                                <div>
                                    <span>{r.name}</span>
                                    <progress
                                        max={Number(rowsOf(q.data)[0]?.value) || 1}
                                        value={Number(r.value)}
                                    />
                                </div>
                                <strong>{bytes(r.value)}</strong>
                                <small
                                    className={`rank-change ${comparable && change !== 0 ? change > 0 ? "rank-up" : "rank-down" : "muted"}`}
                                    aria-label={`${comparison}${comparable && change !== 0 ? change > 0 ? "上涨" : "下降" : ""} ${changeText}`}
                                >
                                    {comparable && change > 0 && <ArrowUp size={13} aria-hidden="true" />}
                                    {comparable && change < 0 && <ArrowDown size={13} aria-hidden="true" />}
                                    {changeText}
                                </small>
                            </div>
                        );
                    })}
                </div>
            )}
        </section>
    );
}
function Queue() {
    const [failed, setFailed] = useState(false),
        [page, setPage] = useState(1),
        [size, setSize] = useState(20),
        [job, setJob] = useState<Row | null>(null);
    const q = useQuery({
            queryKey: ["dashboard-queue"],
            queryFn: () => request("system/getQueueStats"),
            refetchInterval: 30000,
        }),
        jobs = useQuery({
            queryKey: ["dashboard-failed", page, size],
            queryFn: () =>
                request("system/getHorizonFailedJobs", {
                    current: page,
                    page_size: size,
                }),
            enabled: failed,
        });
    const s = q.data?.data || {};
    return (
        <section className="panel queue-panel">
            <header className="section-header">
                <div><h2>后台任务监控</h2><small className="muted">流量记账、订单和通知任务</small></div>
                <Button
                    size="icon"
                    variant="ghost"
                    aria-label="刷新队列"
                    pending={q.isFetching}
                    onClick={() => q.refetch()}
                >
                    <RefreshCw size={15} />
                </Button>
            </header>
            {q.isPending ? (
                <Loading />
            ) : q.isError ? (
                <ErrorState message={errorMessage(q.error)} />
            ) : (
                <>
                    <div className="queue-grid">
                        {[
                            ["任务服务", ({ running: "运行中", partial: "部分暂停", paused: "已暂停", stopped: "未运行", no_workers: "无工作进程" } as Record<string, string>)[s.state] || "未知",
                                `${s.activeProcesses ?? 0} 个工作进程${s.pausedProcesses ? ` · ${s.pausedProcesses} 个暂停` : ""}`, s.state === "running" ? "good" : s.state === "partial" ? "warn" : "bad"],
                            ["定时任务", s.scheduleHealthy ? "正常" : "未正常运行", "负责订单检查、流量重置和统计", s.scheduleHealthy ? "good" : "bad"],
                            ["排队任务", s.pendingJobs, s.delayedJobs ? `另有 ${s.delayedJobs} 个延迟任务` : "等待工作进程处理", Number(s.oldestPendingAge) >= 60 ? "warn" : "info"],
                            ["处理中", s.reservedJobs, "已被工作进程领取的任务", "info"],
                            ["排队任务时长", duration(s.oldestPendingAge), "各队列队首任务创建至今", Number(s.oldestPendingAge) >= 60 ? "warn" : "info"],
                            ["失败任务", s.failedJobs, `保留 ${retention(s.periods?.failedJobs)} · 点击查看`, s.failedJobs > 0 ? "bad" : "info"],
                            ["近期任务", s.recentJobs, `过去 ${retention(s.periods?.recentJobs)}`, "info"],
                            ["每分钟处理", s.jobsPerMinute, "最近统计区间的平均处理量", "info"],
                        ].map(([label, value, hint, tone]) => (
                            <div key={String(label)} data-tone={String(tone)}>
                                <small>{label}</small>
                                {label === "失败任务" ? (
                                    <button className="text-link" onClick={() => setFailed(true)}>{value ?? 0}</button>
                                ) : <strong>{value ?? "—"}</strong>}
                                <small>{hint}</small>
                            </div>
                        ))}
                    </div>
                    <details className="queue-details">
                        <summary>查看各类任务</summary>
                        <p>排队数量持续增加、任务长时间未处理或出现失败时，需要检查。任务时长包含重试前的时间。</p>
                        <div className="queue-table-scroll">
                            <table>
                                <thead><tr><th>任务类别</th><th>排队</th><th>处理中</th><th>延迟</th><th>队首任务时长</th></tr></thead>
                                <tbody>{(s.workload || []).map((row: Row) => <tr key={`${row.connection}:${row.name}`}>
                                    <td title={row.name}>{queueName(row.name)}</td><td>{row.pending}</td><td>{row.reserved}</td><td>{row.delayed}</td><td>{row.pending ? duration(row.oldest_pending_age) : "—"}</td>
                                </tr>)}</tbody>
                            </table>
                        </div>
                    </details>
                </>
            )}
            <Dialog
                open={failed}
                onClose={() => setFailed(false)}
                title="失败任务"
                wide
            >
                <div className="detail-body">
                    <Button
                        size="sm"
                        variant="outline"
                        onClick={() => jobs.refetch()}
                        pending={jobs.isFetching}
                    >
                        刷新
                    </Button>
                    {jobs.isPending ? (
                        <Loading />
                    ) : jobs.isError ? (
                        <ErrorState message={errorMessage(jobs.error)} />
                    ) : (
                        <>
                            <DataTable
                                rows={rowsOf(jobs.data)}
                                columns={[
                                    { key: "id", label: "任务ID" },
                                    { key: "name", label: "任务名称" },
                                    { key: "queue", label: "队列" },
                                    {
                                        key: "failed_at",
                                        label: "失败时间",
                                        format: "time",
                                    },
                                ]}
                                actions={(r) => (
                                    <Button
                                        size="sm"
                                        variant="ghost"
                                        onClick={() => setJob(r)}
                                    >
                                        详情
                                    </Button>
                                )}
                            />
                            <Pagination
                                page={page}
                                size={size}
                                total={jobs.data?.total || 0}
                                onPage={setPage}
                                onSize={(n) => {
                                    setSize(n);
                                    setPage(1);
                                }}
                            />
                        </>
                    )}
                </div>
            </Dialog>
            <Dialog
                open={!!job}
                onClose={() => setJob(null)}
                title="失败任务详情"
                wide
            >
                <div className="detail-body">
                    <h3>异常</h3>
                    <pre className="exception-text">{job?.exception}</pre>
                    <h3>任务数据</h3>
                    <DataView data={job?.payload} />
                </div>
            </Dialog>
        </section>
    );
}
export default function Dashboard() {
    const q = useQuery({
        queryKey: ["dashboard"],
        queryFn: () => request("stat/getStats"),
        refetchInterval: 60000,
    });
    const s = q.data?.data || {};
    const timezone = s.timezone || "Asia/Shanghai";
    const cards = [
        {
            label: "今日收入",
            value: money(s.todayIncome),
            hint: s.dayIncomeGrowth === null ? "昨日无收入，暂无对比" : "较昨日全天",
            growth: s.dayIncomeGrowth,
            icon: ArrowDownToLine,
            tone: "green",
        },
        {
            label: "月收入",
            value: money(s.currentMonthIncome),
            hint: s.monthIncomeGrowth === null ? "上月无收入，暂无对比" : "较上月整月",
            growth: s.monthIncomeGrowth,
            icon: BarChart3,
            tone: "blue",
        },
        {
            label: "待处理工单",
            value: s.ticketPendingTotal,
            hint: s.ticketPendingTotal ? "有工单需要处理" : "无待处理工单",
            icon: MessagesSquare,
            tone: s.ticketPendingTotal > 0 ? "amber" : "neutral",
            attention: s.ticketPendingTotal > 0,
            link: "/user/ticket",
        },
        {
            label: "待处理佣金",
            value: s.commissionPendingTotal,
            hint: s.commissionPendingTotal ? "有佣金需要处理" : "无待处理佣金",
            icon: Bell,
            tone: s.commissionPendingTotal > 0 ? "amber" : "neutral",
            attention: s.commissionPendingTotal > 0,
            link: "/finance/order?commission_status=0&status=3&commission_balance=gt:0",
        },
        {
            label: "月新增用户",
            value: s.currentMonthNewUsers,
            hint: s.userGrowth === null ? "上月无新增，暂无对比" : "较上月整月",
            growth: s.userGrowth,
            icon: Users,
            tone: "blue",
        },
        {
            label: "总用户",
            value: s.totalUsers,
            hint: `有效用户 ${s.activeUsers || 0}`,
            icon: Users,
            tone: "neutral",
        },
        {
            label: "月上传",
            value: bytes(s.monthTraffic?.upload),
            hint: `今日 ${bytes(s.todayTraffic?.upload)} · 原始流量`,
            icon: Upload,
            tone: "green",
        },
        {
            label: "月下载",
            value: bytes(s.monthTraffic?.download),
            hint: `今日 ${bytes(s.todayTraffic?.download)} · 原始流量`,
            icon: Download,
            tone: "blue",
        },
    ];
    return (
        <div className="dashboard">
            {q.isPending ? (
                <Loading />
            ) : q.isError ? (
                <ErrorState message={errorMessage(q.error)} />
            ) : (
                <div className="metric-grid">
                    {cards.map((c) => {
                        const growth = Number(c.growth);
                        const value = c.value ?? 0;
                        return (
                            <section
                                className={`panel metric${c.attention ? " metric-attention" : ""}`}
                                key={c.label}
                            >
                                <div className="metric-label">
                                    <h2>{c.label}</h2>
                                    <c.icon
                                        size={17}
                                        className={`metric-icon tone-${c.tone}`}
                                    />
                                </div>
                                <strong>
                                    {c.link ? (
                                        <Link
                                            className="metric-link"
                                            to={c.link}
                                            aria-label={`${c.label}：${value}`}
                                        >
                                            {value}
                                        </Link>
                                    ) : (
                                        value
                                    )}
                                </strong>
                                <small className="metric-hint">
                                    {c.growth != null && (
                                        <span
                                            className={`metric-trend ${growth > 0 ? "tone-green" : growth < 0 ? "error" : ""}`}
                                        >
                                            {growth > 0 && (
                                                <TrendingUp size={14} />
                                            )}
                                            {growth < 0 && (
                                                <TrendingDown size={14} />
                                            )}
                                            {growth > 0 ? "+" : ""}
                                            {growth || 0}%
                                        </span>
                                    )}
                                    <span>{c.hint}</span>
                                </small>
                            </section>
                        );
                    })}
                </div>
            )}
            <Income key={timezone} timezone={timezone} />
            <div className="dashboard-ranks">
                <TrafficRank type="node" timezone={timezone} />
                <TrafficRank type="user" timezone={timezone} />
            </div>
            <Queue />
        </div>
    );
}
