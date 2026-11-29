import { Select } from "@base-ui/react/select";
import { Check, ChevronDown } from "lucide-react";
import type { Option, Row } from "../lib/types";
import { machineState } from "../lib/metrics";
import { machineStatusTones } from "../lib/status";

const labels = { online: "在线", offline: "离线", inactive: "未激活", never: "从未上报" };

function MachineOption({ option, machine }: { option: Option; machine?: Row }) {
    const state = machine && machineState(machine);
    return <span className="machine-option">
        {state && <span className={`status-dot ${machineStatusTones[state]}`} aria-hidden="true" />}
        <span className="machine-option-name">{option.label}</span>
        {machine && <span className="muted tabular">SID:{machine.id}</span>}
        {state && <small className="muted">{labels[state]}</small>}
    </span>;
}

export default function MachineSelect({ id, label, value, choices, machines, onChange, onOpen }: {
    id?: string;
    label: string;
    value: string | number | null;
    choices: Option[];
    machines: Row[];
    onChange: (value: string | number | null) => void;
    onOpen: () => void;
}) {
    const options = [...choices];
    if (!options.some(o => o.value === "")) options.unshift({ value: "", label: "请选择" });
    const selectedValue = String(value ?? "");
    if (!options.some(o => String(o.value) === selectedValue))
        options.push({ value: value!, label: `服务器 #${value}（状态未知）` });
    const selected = options.find(o => String(o.value) === selectedValue)!;
    const machineFor = (option: Option) => machines.find(m => String(m.id) === String(option.value));
    return <Select.Root value={selectedValue}
        items={options.map(o => ({ value: String(o.value), label: o.label }))}
        onOpenChange={open => { if (open) onOpen(); }}
        onValueChange={next => onChange(options.find(o => String(o.value) === next)?.value ?? null)}>
        <Select.Trigger id={id} className="machine-select" aria-label={label} data-value={selectedValue}>
            <MachineOption option={selected} machine={machineFor(selected)} />
            <ChevronDown size={14} aria-hidden="true" />
        </Select.Trigger>
        <Select.Portal>
            <Select.Positioner sideOffset={4} align="start" alignItemWithTrigger={false} className="machine-select-positioner">
                <Select.Popup className="machine-select-popup">
                    <Select.List>
                        {options.map(option => <Select.Item key={option.value} value={String(option.value)} className="machine-select-item">
                            <Select.ItemText><MachineOption option={option} machine={machineFor(option)} /></Select.ItemText>
                            <Select.ItemIndicator><Check size={14} aria-label="已选中" /></Select.ItemIndicator>
                        </Select.Item>)}
                    </Select.List>
                </Select.Popup>
            </Select.Positioner>
        </Select.Portal>
    </Select.Root>;
}
