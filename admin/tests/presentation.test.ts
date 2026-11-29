import { describe, it, expect } from "vitest";
import { modules, moduleById } from "../src/legacy/modules";
import { editorFields, settingFields } from "../src/legacy/presentation";
import { initialValues, serializeValues } from "../src/lib/forms";
import { configFields } from "../src/modules/settings";
import { nodeTypes } from "../src/modules/fields";

describe("旧版布局的数据兼容性", () => {
    for (const module of modules) {
        for (const creating of [false, true]) {
            const fields = (creating ? module.create?.fields : undefined) || module.fields;
            if (!fields?.length) continue;
            it(`${module.id} ${creating ? "创建" : "编辑"}重新排布后保留字段和条件默认值`, () => {
                const arranged = editorFields(module.id, fields, creating);
                expect(arranged.map(f => f.key).sort()).toEqual(fields.map(f => f.key).sort());
                for (const seed of [{}, { __mode: "batch", type: "trojan", generate_count: 2 }]) {
                    expect(serializeValues(arranged, initialValues(arranged, seed)))
                        .toEqual(serializeValues(fields, initialValues(fields, seed)));
                }
                // Presentation helpers must not mutate the registry or remove validators.
                for (const field of fields) {
                    const presented = arranged.find(f => f.key === field.key && f.show === field.show)!;
                    expect(presented.required).toBe(field.required);
                    expect(presented.min).toBe(field.min);
                    expect(presented.default).toEqual(field.default);
                    expect(presented.kind).toBe(field.kind);
                }
            });
        }
    }
    it.each(Object.keys(nodeTypes))("%s 协议的嵌套字段和生成参数不受显示顺序影响", type => {
        const fields = moduleById("nodes").fields!;
        const arranged = editorFields("nodes", fields);
        const seed = { type, name: "节点", host: "node.invalid", port: "443", server_port: 443, group_ids: [1, 3], rate: 1.5 };
        expect(serializeValues(arranged, initialValues(arranged, seed)))
            .toEqual(serializeValues(fields, initialValues(fields, seed)));
    });
    it("设置重新排序后保留未列出的新配置，并保持开关和订阅地址的提交值", () => {
        const seed = { new_setting: 7, force_https: 1, app_name: "测试", subscribe_url: "https://a.invalid,https://b.invalid" };
        const fields = configFields("site", seed);
        const arranged = settingFields("site", fields);
        expect(serializeValues(arranged, initialValues(arranged, seed)))
            .toEqual(serializeValues(fields, initialValues(fields, seed)));
        expect(fields.find(f => f.key === "subscribe_url")?.kind).not.toBe("textarea");
    });
});
