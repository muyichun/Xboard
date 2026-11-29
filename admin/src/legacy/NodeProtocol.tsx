import { Menu } from "@base-ui/react/menu";
import { Check, ChevronDown } from "lucide-react";
import type { CSSProperties } from "react";
import { nodeTypes } from "../modules/fields";

// Follow the legacy protocol palette; the neutral VLESS label adapts to the theme.
const labels: Record<string, string> = nodeTypes;
const colors: Record<string, string> = {
    shadowsocks: "#489851", vmess: "#cb3180", trojan: "#ebb749",
    hysteria: "#5684e6", vless: "var(--text)", tuic: "#00c853",
    socks: "#2196f3", naive: "#9c27b0", http: "#ff5722",
    mieru: "#4caf50", anytls: "#7e57c2",
};
export function ProtocolBadge({ type }: { type: string }) {
    return <span className="protocol-badge" data-protocol={type}
        style={{ "--protocol-color": colors[type] || "var(--muted)" } as CSSProperties}>
        <span className="protocol-dot" aria-hidden="true" />{labels[type] || type}
    </span>;
}
export function ProtocolSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
    return <Menu.Root>
        <Menu.Trigger id="field-type" className="protocol-select" aria-label="协议类型">
            <ProtocolBadge type={value} /><ChevronDown size={14} aria-hidden="true" />
        </Menu.Trigger>
        <Menu.Portal>
            <Menu.Positioner sideOffset={4} align="end" className="protocol-positioner">
                <Menu.Popup className="action-menu-popup protocol-options" aria-label="协议类型">
                    {Object.keys(colors).map(type => <Menu.Item key={type}
                        aria-label={labels[type]} onClick={() => onChange(type)}>
                        <ProtocolBadge type={type} />
                        {value === type && <Check size={14} aria-label="已选中" />}
                    </Menu.Item>)}
                </Menu.Popup>
            </Menu.Positioner>
        </Menu.Portal>
    </Menu.Root>;
}
