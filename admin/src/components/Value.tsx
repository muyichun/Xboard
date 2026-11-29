import type { Column } from "../lib/types";
import { bytes, money, time } from "../lib/utils";
import { Status } from "./Status";
export function Value({ value, column }: { value: any; column?: Column }) {
    if (value === null || value === undefined || value === "")
        return <span className="muted">—</span>;
    if (column?.options)
        return (
            <Status tone={column.tones?.[String(value)] ?? "neutral"}>
                {column.options[String(value)] ?? String(value)}
            </Status>
        );
    switch (column?.format) {
        case "money":
            return <span className="tabular">{money(value)}</span>;
        case "yuan":
            return <span className="tabular">¥{Number(value).toFixed(2)}</span>;
        case "bytes":
            return <span className="tabular">{bytes(value)}</span>;
        case "time":
            return <span className="muted nowrap">{time(value)}</span>;
        case "boolean":
            return (
                <Status tone={Number(value) === 1 ? "green" : "gray"}>
                    {["is_admin", "is_staff"].includes(column.key)
                        ? Number(value) === 1 ? "是" : "否"
                        : Number(value) === 1 ? "已启用" : "未启用"}
                </Status>
            );
    }
    if (typeof value === "boolean")
        return <Status tone={value ? "green" : "gray"}>{value ? "是" : "否"}</Status>;
    if (Array.isArray(value))
        return (
            <span className="tags">
                {value.map((v, i) => (
                    <span className="badge badge-muted" key={i}>
                        {typeof v === "object"
                            ? (v.name ?? v.label ?? JSON.stringify(v))
                            : String(v)}
                    </span>
                ))}
            </span>
        );
    if (typeof value === "object")
        return (
            <span className="truncate">
                {value.name ?? value.email ?? JSON.stringify(value)}
            </span>
        );
    return (
        <span className="truncate" title={String(value)}>
            {String(value)}
        </span>
    );
}
