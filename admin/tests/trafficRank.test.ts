import { describe, expect, it } from "vitest";
import { trafficRankRange } from "../src/lib/trafficRank";
import { dashboardDate, duration, retention, queueName } from "../src/lib/dashboard";

describe("仪表盘统计展示", () => {
    it("按面板时区提交日期，避免浏览器时区改变排行范围", () => {
        expect(trafficRankRange("2026-11-30", "2026-12-01")).toEqual({start_date:"2026-11-30",end_date:"2026-12-01"});
        const now = new Date("2026-12-05T17:00:00Z");
        expect(dashboardDate(0, "Asia/Shanghai", now)).toBe("2026-12-06");
        expect(dashboardDate(1, "Asia/Shanghai", now)).toBe("2026-12-05");
        expect(dashboardDate(0, "America/Los_Angeles", now)).toBe("2026-12-05");
    });
    it("正确显示跨月、闰年日期", () => {
        expect(dashboardDate(1, "Asia/Shanghai", new Date("2028-03-01T02:00:00Z"))).toBe("2028-02-29");
        expect(dashboardDate(1, "Asia/Shanghai", new Date("2027-01-01T02:00:00Z"))).toBe("2026-12-31");
    });
    it("未知等待时长不伪装成零，保留期分钟换算正确", () => {
        expect(duration(null)).toBe("—"); expect(duration(0)).toBe("0 秒");
        expect(duration(65)).toBe("1 分 5 秒");
        expect(retention(10080)).toBe("7 天"); expect(retention(60)).toBe("1 小时");
        expect(queueName("traffic_fetch")).toBe("流量记账");
    });
});
