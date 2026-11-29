import { useEffect, useRef, type ReactNode } from "react";
import type { UseFormReturn } from "react-hook-form";
import { ArrowRightLeft } from "lucide-react";
import { Button } from "../components/ui/button";
import { Dialog, DialogHeaderActions } from "../components/ui/dialog";
import type { Field, Row } from "../lib/types";
import { initialValues } from "../lib/forms";
import { get } from "../lib/utils";
import { nodeMainFields, nodePanelFor, nodeTabs } from "./nodeEditorLayout";

export function NodeEncryptionInput({ id, value, onChange }: {
    id: string; value: string; onChange: (value: string) => void;
}) {
    let config: Row;
    try { config = JSON.parse(value || "{}"); } catch {
        return <textarea id={id} value={value} onChange={e => onChange(e.target.value)} />;
    }
    const update = (key: string, next: unknown) => onChange(JSON.stringify({ ...config, [key]: next }, null, 2));
    return <div className="node-encryption">
        <label className="switch-line">
            <input id={id} type="checkbox" role="switch" checked={!!config?.enabled}
                onChange={e => update("enabled", e.target.checked)} />
        </label>
        {config?.enabled && <div className="node-encryption-keys">
            <label>客户端加密<input value={config.encryption || ""} onChange={e => update("encryption", e.target.value)} /></label>
            <label>服务端解密<input value={config.decryption || ""} onChange={e => update("decryption", e.target.value)} /></label>
        </div>}
    </div>;
}

export default function NodeEditor({ fields, visibleFields, renderField, form, panel, setPanel }: {
    fields: Field[]; visibleFields: Field[]; renderField: (field: Field) => ReactNode;
    form: UseFormReturn<Row>; panel: string | null; setPanel: (panel: string | null) => void;
}) {
    const snapshot = useRef<Record<string, any> | null>(null);
    const network = panel === "network";
    const panelFields = fields.filter(f => {
        const key = nodePanelFor(f.key);
        return network ? key === "network" : !!key && key !== "network";
    });
    useEffect(() => {
        if (panel && !snapshot.current) snapshot.current = Object.fromEntries(
            panelFields.map(f => [f.key, structuredClone(form.getValues(f.key))]),
        );
    }, [panel]);
    // Conditional settings receive their declared defaults when first enabled.
    // Never replace a stored value or a value the administrator has cleared.
    useEffect(() => {
        for (const f of visibleFields) {
            if (f.default !== undefined && form.getValues(f.key) === undefined) {
                form.setValue(f.key, get(initialValues([f], form.getValues()), f.key));
            }
        }
    }, [visibleFields, form]);
    function cancel() {
        for (const [key, value] of Object.entries(snapshot.current || {})) {
            form.setValue(key, value);
            form.clearErrors(key);
        }
        snapshot.current = null;
        setPanel(null);
    }
    async function apply() {
        const keys = panelFields.map(f => f.key);
        if (!await form.trigger(keys)) {
            const invalid = keys.find(key => form.getFieldState(key).invalid);
            if (invalid) {
                setPanel(nodePanelFor(invalid));
                requestAnimationFrame(() => document.getElementById(`field-${invalid}`)?.focus());
            }
            return;
        }
        snapshot.current = null;
        setPanel(null);
    }
    const main = nodeMainFields(visibleFields);
    const typeField = visibleFields.find(f => f.key === "type");
    const tabs = nodeTabs.filter(([key]) => visibleFields.some(f => nodePanelFor(f.key) === key));
    return <>
        <DialogHeaderActions>{typeField && renderField(typeField)}</DialogHeaderActions>
        <div className="node-fields">
            {main.map(f => <div key={f.key} className={`node-field-slot node-field-${f.key.replaceAll(".", "-")}`}>
                {f.key === "protocol_settings.network" && <Button type="button" variant="ghost" size="sm"
                    className="node-network-action" onClick={() => setPanel("network")}>编辑协议</Button>}
                {renderField(f)}
                {f.key === "port" && <Button type="button" variant="ghost" size="icon" className="node-port-sync"
                    aria-label="同步到服务端口" title="同步到服务端口"
                    onClick={() => form.setValue("server_port", form.getValues("port"), { shouldDirty: true, shouldValidate: true })}>
                    <ArrowRightLeft size={15} />
                </Button>}
            </div>)}
        </div>
        <Dialog open={!!panel} onClose={cancel} title={network ? "编辑传输协议" : "高级协议配置"}
            className="node-advanced editor-node">
            {!network && <div className="node-advanced-tabs" role="tablist" aria-label="高级协议配置">
                {tabs.map(([key, label], i) => <button type="button" key={key} role="tab"
                    id={`node-tab-${key}`} aria-controls="node-advanced-panel" aria-selected={panel === key}
                    tabIndex={panel === key ? 0 : -1} onClick={() => setPanel(key)}
                    onKeyDown={e => {
                        const next = e.key === "ArrowRight" ? (i + 1) % tabs.length
                            : e.key === "ArrowLeft" ? (i + tabs.length - 1) % tabs.length
                            : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : -1;
                        if (next < 0) return;
                        e.preventDefault();
                        setPanel(tabs[next][0]);
                        document.getElementById(`node-tab-${tabs[next][0]}`)?.focus();
                    }}>{label}</button>)}
            </div>}
            <div id="node-advanced-panel" className="node-advanced-body" role={network ? undefined : "tabpanel"}
                aria-labelledby={network ? undefined : `node-tab-${panel}`}>
                {visibleFields.filter(f => nodePanelFor(f.key) === panel).map(renderField)}
            </div>
            <footer className="form-footer">
                <Button type="button" variant="outline" onClick={cancel}>取消</Button>
                <Button type="button" onClick={apply}>保存</Button>
            </footer>
        </Dialog>
    </>;
}
