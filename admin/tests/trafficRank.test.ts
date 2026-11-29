import { describe, expect, it } from "vitest";
import { trafficRankRange } from "../src/lib/trafficRank";

describe("流量排行日期范围", () => {
    it.each([
        ["2026-11-30", "2026-11-30", "2026-12-01", "2026-11-29"],
        ["2026-12-26", "2026-12-31", "2027-01-01", "2026-12-20"],
        ["2028-02-28", "2028-02-29", "2028-03-01", "2028-02-26"],
    ])("%s 至 %s 包含完整日汇总和前期零点", (start, end, next, previous) => {
        const range = trafficRankRange(start, end);
        expect(range.start_time).toBe(new Date(`${start}T00:00:00`).getTime() / 1000);
        expect(range.end_time).toBe(new Date(`${next}T00:00:00`).getTime() / 1000);
        expect(range.start_time - (range.end_time - range.start_time)).toBe(
            new Date(`${previous}T00:00:00`).getTime() / 1000,
        );
    });
});
