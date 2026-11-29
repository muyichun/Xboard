import { Menu } from "@base-ui/react/menu";
import { LoaderCircle, MoreHorizontal } from "lucide-react";
import { useAsyncAction } from "../lib/useAsyncAction";
export function ActionMenu({
    label,
    items,
}: {
    label: string;
    items: { label: string; onClick: () => void; danger?: boolean }[];
}) {
    const action = useAsyncAction();
    return (
        <>
            <Menu.Root highlightItemOnHover={false}>
                <Menu.Trigger
                    className="button button-ghost button-icon"
                    aria-label={label}
                    disabled={action.pending}
                    aria-busy={action.pending || undefined}
                >
                    {action.pending ? <LoaderCircle className="saving-icon" size={16} aria-hidden="true" /> : <MoreHorizontal size={18} />}
                </Menu.Trigger>
                <Menu.Portal>
                    <Menu.Positioner sideOffset={4} align="end">
                        <Menu.Popup className="action-menu-popup">
                            {items.map((item) => (
                                <Menu.Item
                                    key={item.label}
                                    className={item.danger ? "error" : ""}
                                    onClick={() => action.run(item.onClick)}
                                >
                                    {item.label}
                                </Menu.Item>
                            ))}
                        </Menu.Popup>
                    </Menu.Positioner>
                </Menu.Portal>
            </Menu.Root>
            {action.error && <span className="button-error" role="alert">{action.error}</span>}
        </>
    );
}
