// Match the legacy dashboard: the end is the next day's midnight. Using
// 23:59:59 excludes the previous day's midnight from the comparison period.
export function trafficRankRange(start: string, end: string) {
    const from = new Date(`${start}T00:00:00`);
    const to = new Date(`${end}T00:00:00`);
    to.setDate(to.getDate() + 1);
    return {
        start_time: Math.floor(from.getTime() / 1000),
        end_time: Math.floor(to.getTime() / 1000),
    };
}
