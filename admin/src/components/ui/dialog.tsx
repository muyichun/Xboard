import { Dialog as Primitive } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "./button";
const HeaderActions = createContext<HTMLElement | null>(null);
const DialogDepth = createContext(0);
export function DialogHeaderActions({ children }: { children: ReactNode }) {
    const target = useContext(HeaderActions);
    return target ? createPortal(children, target) : null;
}
export function Dialog({
    open,
    onClose,
    title,
    description,
    children,
    wide = false,
    className = "",
}: {
    open: boolean;
    onClose: () => void;
    title: string;
    description?: string;
    children: ReactNode;
    wide?: boolean;
    className?: string;
}) {
    const [headerActions, setHeaderActions] = useState<HTMLDivElement | null>(null);
    const depth = useContext(DialogDepth);
    return (
        <Primitive.Root open={open} onOpenChange={(o) => !o && onClose()}>
            <Primitive.Portal>
                <Primitive.Backdrop className="dialog-backdrop" style={{ zIndex: 100 + depth * 10 }} />
                <Primitive.Popup
                    className={`dialog ${wide ? "dialog-wide" : ""} ${className}`}
                    style={{ zIndex: 101 + depth * 10 }}
                >
                    <header className="dialog-header">
                        <div>
                            <Primitive.Title>{title}</Primitive.Title>
                            {description && (
                                <Primitive.Description>
                                    {description}
                                </Primitive.Description>
                            )}
                        </div>
                        <div className="dialog-header-actions" ref={setHeaderActions} />
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label="关闭"
                            onClick={onClose}
                        >
                            <X size={20} />
                        </Button>
                    </header>
                    <DialogDepth.Provider value={depth + 1}>
                        <HeaderActions.Provider value={headerActions}>{children}</HeaderActions.Provider>
                    </DialogDepth.Provider>
                </Primitive.Popup>
            </Primitive.Portal>
        </Primitive.Root>
    );
}
