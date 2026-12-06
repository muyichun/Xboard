import NodeEditor, { NodeEncryptionInput } from "../legacy/NodeEditor";
import { ProtocolSelect } from "../legacy/NodeProtocol";
import MachineSelect from "../legacy/MachineSelect";
import { nodePanelFor } from "../legacy/nodeEditorLayout";
import type { FormLayout } from "../legacy/presentation";
import VisibilitySwitch from "./VisibilitySwitch";
import Markdown from "./Markdown";
import { Tags, Rewards, TimeRanges } from "../legacy/FormControls";
import FieldActions, { ParentInput } from "../legacy/FieldActions";
import { lazy, Suspense, useMemo, useState, useRef, useEffect } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery } from "@tanstack/react-query";
import type { Field, Row, Option } from "../lib/types";
import { request } from "../lib/api";
import { get, rowsOf, errorMessage } from "../lib/utils";
import { Button } from "./ui/button";
import { Loading, Notice } from "./Feedback";
const Editor = lazy(() => import("./Editor"));
export const sourceEndpoints = {
    plans: "plan/fetch",
    groups: "server/group/fetch",
    machines: "server/machine/fetch",
    routes: "server/route/fetch",
    templates: "gift-card/templates",
};
export { initialValues, serializeValues } from "../lib/forms";
import { initialValues, serializeValues } from "../lib/forms";
export function OptionInput({
    id,
    field,
    value,
    onChange,
    collapsed = false,
}: {
    id?: string;
    collapsed?: boolean;
    field: Field;
    value: any;
    onChange: (v: any) => void;
}) {
    const q = useQuery({
        queryKey: ["options", field.source],
        queryFn: () =>
            request(sourceEndpoints[field.source!], { per_page: 1000 }),
        enabled: !!field.source,
        staleTime: 30000,
    });
    const choices: Option[] = [
        ...(field.options || []),
        ...(field.source
            ? rowsOf(q.data).map((r) => ({
                  value: r.id,
                  label: r.name || r.remarks || String(r.id),
              }))
            : []),
    ];
    const picker = useRef<HTMLDetailsElement>(null);
    useEffect(() => {
        if (!collapsed || field.kind !== "multi") return;
        const closeOutside = (e: PointerEvent) => {
            const details = picker.current;
            if (details?.open && e.target instanceof Node && !details.contains(e.target))
                details.open = false;
        };
        document.addEventListener("pointerdown", closeOutside, true);
        return () => document.removeEventListener("pointerdown", closeOutside, true);
    }, [collapsed, field.kind]);
    if (field.kind === "multi") {
        value = Array.isArray(value)
            ? value
            : value == null || value === ""
              ? []
              : [value];
        const content = (
            <div className="multi-options">
                {q.isError && <span className="error">选项加载失败</span>}
                {choices.length === 0 ? (
                    <span className="muted">暂无可选项</span>
                ) : (
                    choices.map((o) => (
                        <label key={o.value}>
                            <input
                                type="checkbox"
                                checked={(value || [])
                                    .map(String)
                                    .includes(String(o.value))}
                                onChange={(e) =>
                                    onChange(
                                        e.target.checked
                                            ? [...(value || []), o.value]
                                            : (value || []).filter(
                                                  (v: any) =>
                                                      String(v) !==
                                                      String(o.value),
                                              ),
                                    )
                                }
                            />
                            {o.label}
                        </label>
                    ))
                )}
            </div>
        );
        return collapsed ? (
            <details
                className="multi-picker"
                ref={picker}
                onBlur={(e) => {
                    const next = e.relatedTarget;
                    // Clicking label text can briefly focus the enclosing dialog.
                    // Keep the label laid out until its native checkbox click completes.
                    if (next instanceof Node && !e.currentTarget.contains(next) &&
                        !next.contains(e.currentTarget))
                        e.currentTarget.open = false;
                }}
                onKeyDown={(e) => {
                    if (e.key === "Escape" && picker.current?.open) {
                        e.preventDefault();
                        e.stopPropagation();
                        picker.current.open = false;
                        picker.current.querySelector("summary")?.focus();
                    }
                }}
            >
                <summary id={id} aria-label={field.label}>
                    <span className={value.length ? undefined : "muted"}>
                        {value.length
                            ? value.map((v: any) => choices.find((o) =>
                                String(o.value) === String(v))?.label || String(v)).join("、")
                            : q.isLoading ? "加载中…" : "请选择"}
                    </span>
                </summary>
                {content}
            </details>
        ) : (
            content
        );
    }
    if (field.source === "machines")
        return <>
            <MachineSelect id={id} label={field.label} value={value}
                choices={choices} machines={rowsOf(q.data)} onChange={onChange}
                onOpen={() => { void q.refetch(); }} />
            {q.isLoading && <small className="muted">正在加载服务器…</small>}
            {q.isError && <small className="error" role="alert">服务器状态加载失败，请重新展开重试</small>}
        </>;
    return (
        <select
            id={id}
            aria-label={id ? undefined : field.label}
            value={value ?? ""}
            onChange={(e) => {
                const o = choices.find(
                    (o) => String(o.value) === e.target.value,
                );
                onChange(o?.value ?? null);
            }}
        >
            {!choices.some(o => o.value === "") && <option value="">请选择</option>}
            {value != null &&
                value !== "" &&
                !choices.some((o) => String(o.value) === String(value)) && (
                    <option value={value}>{String(value)}</option>
                )}
            {choices.map((o) => (
                <option key={o.value} value={o.value}>
                    {o.label}
                </option>
            ))}
        </select>
    );
}
export function Form({
    fields,
    seed = {},
    onSubmit,
    onCancel,
    submitLabel = "保存",
    children,
    afterFields,
    onDraft,
    successMessage,
    layout,
}: {
    fields: Field[];
    seed?: Row;
    onSubmit: (values: Row) => Promise<void>;
    onCancel?: () => void;
    submitLabel?: string;
    children?: React.ReactNode;
    afterFields?: React.ReactNode;
    onDraft?: (v: Row) => void;
    successMessage?: string;
    layout?: FormLayout;
}) {
    const [error, setError] = useState("");
    const schema = useMemo(
        () =>
            z
                .object({})
                .passthrough()
                .superRefine((values, ctx) => {
                    fields.forEach((f) => {
                        if (f.show && !f.show(values)) return;
                        const v = get(values, f.key);
                        if (
                            f.required &&
                            (v === undefined ||
                                v === null ||
                                v === "" ||
                                (Array.isArray(v) && !v.length))
                        )
                            ctx.addIssue({
                                code: "custom",
                                path: f.key.split("."),
                                message: `请填写${f.label}`,
                            });
                        if (
                            ["number", "money", "bytes"].includes(
                                f.kind || "",
                            ) &&
                            v !== "" &&
                            v != null &&
                            (!Number.isFinite(Number(v)) ||
                                (f.min !== undefined && Number(v) < f.min))
                        )
                            ctx.addIssue({
                                code: "custom",
                                path: f.key.split("."),
                                message: `请输入${f.min === undefined ? "有效数字" : `不小于 ${f.min} 的数字`}`,
                            });
                        if (
                            f.max !== undefined &&
                            v !== "" &&
                            v != null &&
                            Number(v) > f.max
                        )
                            ctx.addIssue({
                                code: "custom",
                                path: f.key.split("."),
                                message: `最大值为 ${f.max}`,
                            });
                        if (
                            typeof v === "string" &&
                            ((f.minLength !== undefined &&
                                v.length < f.minLength) ||
                                (f.maxLength !== undefined &&
                                    v.length > f.maxLength))
                        )
                            ctx.addIssue({
                                code: "custom",
                                path: f.key.split("."),
                                message: `请输入 ${f.minLength || 0}–${f.maxLength || "不限"} 个字符`,
                            });
                        if (
                            (f.kind === "json" ||
                                (f.kind === "code" && f.language === "json")) &&
                            v
                        ) {
                            try {
                                const parsed = JSON.parse(v);
                                if (
                                    f.default !== undefined &&
                                    typeof f.default === "object" &&
                                    (parsed === null ||
                                        typeof parsed !== "object" ||
                                        Array.isArray(parsed) !==
                                            Array.isArray(f.default))
                                )
                                    throw new Error("shape");
                            } catch {
                                ctx.addIssue({
                                    code: "custom",
                                    path: f.key.split("."),
                                    message: "请输入有效的 JSON",
                                });
                            }
                        }
                    });
                }),
        [fields],
    );
    const form = useForm<Row>({
        defaultValues: initialValues(fields, seed),
        resolver: zodResolver(schema) as any,
    });
    const values = form.watch();
    const protocolDrafts = useRef<Record<string, Row>>({});
    const lastDraft = useRef("");
    const onDraftRef = useRef(onDraft);
    onDraftRef.current = onDraft;
    const saving = useRef(false);
    const [submitting, setSubmitting] = useState(false);
    const [savedSignature, setSavedSignature] = useState<string | null>(null);
    const signature = JSON.stringify(values);
    useEffect(() => {
        if (signature !== lastDraft.current) {
            lastDraft.current = signature;
            onDraftRef.current?.(values);
        }
    }, [signature]);
    const visibleFields = fields.filter(
        (field) => !field.show || field.show(values),
    );
    const footerField = layout === "plan" ? visibleFields.find((f) => f.key === "force_update") : undefined;
    const bodyFields = visibleFields.filter((f) => f !== footerField);
    const priceField = layout === "plan" ? bodyFields.find((f) => f.key === "prices.monthly") : undefined;
    const groups = [
        ...new Set(bodyFields.map((f) => f.group || "基本信息")),
    ];
    const [nodePanel, setNodePanel] = useState<string | null>(null);
    const renderField = (f: Field) => (
        <div
            className={`field ${["textarea", "json", "code", "tags", "multi", "lines", "markdown", "rewards", "time-ranges", "env"].includes(f.kind || "") ? "field-wide" : ""}`}
            key={f.key}
            data-field={f.key}
            data-kind={f.kind || "text"}
            data-span={f.span}
        >
            <div className="field-heading">
                <label htmlFor={`field-${f.key}`}>
                    {f.label}{f.required && <span className="required"> *</span>}
                </label>
                {(f.source === "groups" || (layout === "node" && f.key === "protocol_settings.padding_scheme")) && <FieldActions field={f} form={form} values={values} />}
            </div>
            <Controller
                control={form.control}
                name={f.key}
                render={({ field }) => {
                    const id = `field-${f.key}`;
                    const SelectControl = layout === "node" && f.key === "type" ? ProtocolSelect : OptionInput;
                    if (layout === "node" && f.key === "protocol_settings.encryption")
                        return <NodeEncryptionInput id={id} value={field.value} onChange={field.onChange} />;
                    if (layout === "node" && f.key === "protocol_settings.flow")
                        return <select id={id} value={field.value || ""} onChange={field.onChange}>
                            <option value="">无</option>
                            <option value="xtls-rprx-vision">xtls-rprx-vision</option>
                            {field.value && field.value !== "xtls-rprx-vision" && <option value={field.value}>{field.value}</option>}
                        </select>;
                    if (f.key === "parent_id")
                        return (
                            <ParentInput
                                value={field.value}
                                values={values}
                                onChange={(
                                    id,
                                    rate,
                                ) => {
                                    field.onChange(
                                        id,
                                    );
                                    if (
                                        rate != null
                                    )
                                        form.setValue(
                                            "rate",
                                            rate,
                                        );
                                }}
                            />
                        );
                    if (f.kind === "markdown")
                        return (
                            <Markdown
                                id={id}
                                value={
                                    field.value ||
                                    ""
                                }
                                onChange={
                                    field.onChange
                                }
                            />
                        );
                    if (f.kind === "rewards")
                        return (
                            <Rewards
                                value={field.value}
                                onChange={
                                    field.onChange
                                }
                            />
                        );
                    if (f.kind === "time-ranges")
                        return (
                            <TimeRanges
                                value={field.value}
                                onChange={
                                    field.onChange
                                }
                            />
                        );
                    if (
                        f.kind === "lines" ||
                        f.kind === "env"
                    )
                        return (
                            <textarea
                                id={id}
                                rows={5}
                                value={
                                    field.value ||
                                    ""
                                }
                                onChange={
                                    field.onChange
                                }
                            />
                        );
                    if (
                        f.kind === "select" ||
                        f.kind === "multi"
                    )
                        return (
                            <div>
                                <SelectControl
                                    collapsed
                                    id={id}
                                    field={
                                        f.key ===
                                            "protocol_settings.tls" &&
                                        ![
                                            "vless",
                                            "trojan",
                                        ].includes(
                                            values.type,
                                        )
                                            ? {
                                                  ...f,
                                                  options:
                                                      f.options?.filter(
                                                          (
                                                              o,
                                                          ) =>
                                                              String(
                                                                  o.value,
                                                              ) !==
                                                              "2",
                                                      ),
                                              }
                                            : f
                                    }
                                    value={
                                        field.value
                                    }
                                    onChange={(
                                        v,
                                    ) => {
                                        if (
                                            f.key ===
                                                "type" &&
                                            values.protocol_settings
                                        )
                                            protocolDrafts.current[
                                                values.type
                                            ] = {
                                                protocol_settings:
                                                    structuredClone(
                                                        values.protocol_settings,
                                                    ),
                                                extra: values.__protocol_extra,
                                            };
                                        field.onChange(
                                            v,
                                        );
                                        if (
                                            f.key ===
                                                "type" &&
                                            fields.some(
                                                (
                                                    x,
                                                ) =>
                                                    x.key.startsWith(
                                                        "protocol_settings.",
                                                    ),
                                            )
                                        ) {
                                            const defaults =
                                                initialValues(
                                                    fields.filter(
                                                        (
                                                            x,
                                                        ) =>
                                                            x.key ===
                                                                "type" ||
                                                            x.key.startsWith(
                                                                "protocol_settings.",
                                                            ),
                                                    ),
                                                    {
                                                        type: v,
                                                    },
                                                );
                                            form.setValue(
                                                "protocol_settings",
                                                protocolDrafts
                                                    .current[
                                                    String(
                                                        v,
                                                    )
                                                ]
                                                    ?.protocol_settings ||
                                                    defaults.protocol_settings ||
                                                    {},
                                            );
                                            form.setValue(
                                                "__protocol_extra",
                                                protocolDrafts
                                                    .current[
                                                    String(
                                                        v,
                                                    )
                                                ]
                                                    ?.extra ||
                                                    "{}",
                                            );
                                        }
                                    }}
                                />
                            </div>
                        );
                    if (f.kind === "visibility")
                        return (
                            <VisibilitySwitch
                                id={id}
                                visible={
                                    Number(
                                        field.value,
                                    ) === 1
                                }
                                label={f.label}
                                onChange={() =>
                                    field.onChange(
                                        Number(
                                            field.value,
                                        ) !== 1,
                                    )
                                }
                            />
                        );
                    if (f.kind === "boolean")
                        return (
                            <label className={f.showSwitchState ? "switch-line switch-line-status" : "switch-line"}>
                                <input
                                    id={id}
                                    type="checkbox"
                                    role="switch"
                                    checked={
                                        !!field.value
                                    }
                                    onChange={(e) =>
                                        field.onChange(
                                            e.target
                                                .checked,
                                        )
                                    }
                                />
                                <span className={f.showSwitchState ? "switch-state" : "sr-only"}>
                                    {field.value
                                        ? "已开启"
                                        : "已关闭"}
                                </span>
                            </label>
                        );
                    if (f.kind === "tags")
                        return (
                            <Tags
                                id={id}
                                reservedTag={
                                    f.reservedTag
                                }
                                value={field.value}
                                onChange={
                                    field.onChange
                                }
                            />
                        );
                    if (f.kind === "code")
                        return (
                            <Suspense
                                fallback={
                                    <Loading />
                                }
                            >
                                <Editor
                                    value={
                                        field.value ||
                                        ""
                                    }
                                    onChange={
                                        field.onChange
                                    }
                                    language={
                                        f.language ||
                                        (f.key.includes(
                                            "singbox",
                                        )
                                            ? "json"
                                            : f.key.includes(
                                                    "content",
                                                ) ||
                                                f.key.includes(
                                                    "body",
                                                )
                                              ? "html"
                                              : "yaml")
                                    }
                                />
                            </Suspense>
                        );
                    if (
                        f.kind === "textarea" ||
                        f.kind === "json"
                    )
                        return (
                            <textarea
                                id={id}
                                rows={
                                    f.kind ===
                                    "json"
                                        ? 8
                                        : 3
                                }
                                className={
                                    f.kind ===
                                    "json"
                                        ? "code-input"
                                        : ""
                                }
                                {...field}
                                value={
                                    field.value ??
                                    ""
                                }
                            />
                        );
                    return (
                        <input
                            id={id}
                            name={field.name}
                            ref={field.ref}
                            onBlur={field.onBlur}
                            type={
                                f.kind ===
                                "datetime"
                                    ? "datetime-local"
                                    : f.kind ===
                                        "date"
                                      ? "date"
                                      : f.kind ===
                                          "password"
                                        ? "password"
                                        : [
                                                "number",
                                                "money",
                                                "bytes",
                                            ].includes(
                                                f.kind ||
                                                    "",
                                            )
                                          ? "number"
                                          : "text"
                            }
                            disabled={
                                f.key === "rate" &&
                                !!values.parent_id
                            }
                            step="any"
                            min={f.min}
                            value={
                                field.value ?? ""
                            }
                            onChange={(e) =>
                                field.onChange(
                                    [
                                        "number",
                                        "money",
                                        "bytes",
                                    ].includes(
                                        f.kind ||
                                            "",
                                    )
                                        ? e.target
                                              .value ===
                                          ""
                                            ? ""
                                            : Number(
                                                  e
                                                      .target
                                                      .value,
                                              )
                                        : e.target
                                              .value,
                                )
                            }
                            autoComplete={
                                f.kind ===
                                "password"
                                    ? "new-password"
                                    : "off"
                            }
                        />
                    );
                }}
            />
            {f !== priceField && f.source !== "groups" && !(layout === "node" && ["port", "protocol_settings.padding_scheme"].includes(f.key)) && <FieldActions
                field={f}
                form={form}
                values={values}
            />}
            {f.hint && <small>{f.hint}</small>}
            {get(form.formState.errors, f.key)
                ?.message && (
                <small
                    role="alert"
                    className="error"
                >
                    {String(
                        get(
                            form.formState.errors,
                            f.key,
                        ).message,
                    )}
                </small>
            )}
        </div>
    );
    return (
        <form
            onSubmit={form.handleSubmit(async (v) => {
                if (saving.current) return;
                saving.current = true;
                setSubmitting(true);
                setSavedSignature(null);
                setError("");
                const submittedSignature = JSON.stringify(v);
                try {
                    await onSubmit(serializeValues(fields, v));
                    setSavedSignature(submittedSignature);
                } catch (e) {
                    const server = (e as any)?.response?.data?.errors;
                    if (server)
                        Object.entries(server).forEach(([k, v]) =>
                            form.setError(k, {
                                message: Array.isArray(v)
                                    ? v.join("；")
                                    : String(v),
                            }),
                        );
                    setError(errorMessage(e));
                } finally {
                    saving.current = false;
                    setSubmitting(false);
                }
            }, (errors) => {
                if (layout !== "node") return;
                const invalid = visibleFields.find(f => get(errors, f.key)?.message);
                if (invalid && nodePanelFor(invalid.key)) setNodePanel(nodePanelFor(invalid.key));
            })}
            className={`edit-form form-${layout || "default"} ${layout === "plan" ? "plan-form" : ""}`}
        >
            <div className="form-body">
                <Notice message={error} error />
                {children}
                {layout === "node" ? <NodeEditor fields={fields} visibleFields={bodyFields}
                    renderField={renderField} form={form} panel={nodePanel} setPanel={setNodePanel} /> : groups.map((group) => (
                    <section className="field-group" key={group} data-group={group}>
                        {layout !== "settings" &&
                            !(layout === "plan" && group === "套餐说明") &&
                            groups.length > 1 && (
                                <h3>{group}</h3>
                            )}
                        {priceField && group === "销售价格" && <>
                            <small className="muted">单位：元，留空表示不开启该周期。</small>
                            <FieldActions field={priceField} form={form} values={values} />
                        </>}
                        <div className="form-grid">
                            {bodyFields
                                .filter(
                                    (f) => (f.group || "基本信息") === group,
                                )
                                .map(renderField)}
                        </div>
                    </section>
                ))}
                {afterFields}
            </div>
            <footer className="form-footer">
                {layout === "node" && <Button type="button" variant="outline" className="node-advanced-button"
                    onClick={() => setNodePanel("cert")}>高级设置</Button>}
                {footerField && seed.id != null && <label className="plan-sync" title={footerField.hint}>
                    <Controller control={form.control} name={footerField.key} render={({ field }) => (
                        <input id={`field-${footerField.key}`} type="checkbox" checked={!!field.value}
                            onChange={(e) => field.onChange(e.target.checked)} />
                    )} />
                    {footerField.label}
                </label>}
                {onCancel && (
                    <Button type="button" variant="outline" onClick={onCancel}>
                        取消
                    </Button>
                )}
                <Button type="submit" disabled={submitting || form.formState.isSubmitting}
                    pending={submitting || form.formState.isSubmitting}
                    aria-busy={submitting || undefined}>
                    {submitting || form.formState.isSubmitting ? "正在保存…" : submitLabel}
                </Button>
                {successMessage && savedSignature === signature && !submitting && (
                    <span className="form-save-result" role="status">{successMessage}</span>
                )}
            </footer>
        </form>
    );
}
