// Calendar dates are interpreted in the panel timezone by the server.
export function trafficRankRange(start: string, end: string) {
    return { start_date: start, end_date: end };
}
