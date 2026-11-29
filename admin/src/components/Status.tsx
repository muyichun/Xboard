import type { ReactNode } from "react";
import type { StatusTone } from "../lib/types";

export function Status({
    children,
    tone = "neutral",
}: {
    children: ReactNode;
    tone?: StatusTone;
}) {
    return <span className={`status-badge status-${tone}`}>{children}</span>;
}
