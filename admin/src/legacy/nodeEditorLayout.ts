import type { Field } from "../lib/types";

export const nodeTabs = [
    ["cert", "TLS"], ["multiplex", "多路复用"],
    ["outbounds", "自定义 Outbounds"], ["routes", "自定义 Routes"], ["extra", "其他参数"],
] as const;
export function nodePanelFor(key: string): string | null {
    if (key.startsWith("cert_config.")) return "cert";
    if (key.startsWith("protocol_settings.multiplex.")) return "multiplex";
    if (key === "custom_outbounds") return "outbounds";
    if (key === "custom_routes") return "routes";
    if (key === "protocol_settings.network_settings") return "network";
    if (["__protocol_extra", "ips", "excludes", "spectific_key"].includes(key)) return "extra";
    return null;
}
const order = [
    "name", "rate", "rate_time_enable", "rate_time_ranges", "transfer_enable", "code",
    "tags", "group_ids", "host", "port", "server_port",
    "protocol_settings.version", "protocol_settings.cipher", "protocol_settings.plugin",
    "protocol_settings.plugin_opts", "protocol_settings.tls", "protocol_settings.reality_settings.*",
    "protocol_settings.obfs.*", "protocol_settings.tls.*", "protocol_settings.tls_settings.*",
    "protocol_settings.network", "protocol_settings.flow", "protocol_settings.encryption",
    "protocol_settings.utls.*", "protocol_settings.congestion_control", "protocol_settings.udp_relay_mode",
    "protocol_settings.alpn", "protocol_settings.bandwidth.*", "protocol_settings.hop_interval",
    "protocol_settings.padding_scheme", "protocol_settings.transport", "protocol_settings.traffic_pattern",
];
export function nodeMainFields(fields: Field[]): Field[] {
    const rank = (key: string) => {
        const tail = ["parent_id", "route_ids", "machine_id", "enabled"].indexOf(key);
        if (tail >= 0) return order.length + 1 + tail;
        const i = order.findIndex(k => k.endsWith(".*") ? key.startsWith(k.slice(0, -1)) : k === key);
        return i < 0 ? order.length : i;
    };
    return fields.filter(f => f.key !== "type" && !nodePanelFor(f.key))
        .sort((a, b) => rank(a.key) - rank(b.key));
}
