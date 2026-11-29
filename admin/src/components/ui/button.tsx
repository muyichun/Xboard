import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva } from "class-variance-authority";
import { cn } from "../../lib/utils";
import { useAsyncAction } from "../../lib/useAsyncAction";
import type { ComponentProps } from "react";
import { LoaderCircle } from "lucide-react";
const styles = cva("button", {
    variants: {
        variant: {
            default: "button-primary",
            outline: "button-outline",
            ghost: "button-ghost",
            destructive: "button-danger",
        },
        size: { default: "", sm: "button-sm", icon: "button-icon" },
    },
    defaultVariants: { variant: "default", size: "default" },
});
export function Button({
    className,
    variant = "default",
    size = "default",
    onClick,
    children,
    disabled,
    pending = false,
    ...props
}: ComponentProps<typeof ButtonPrimitive> & {
    variant?: "default" | "outline" | "ghost" | "destructive";
    size?: "default" | "sm" | "icon";
    pending?: boolean;
}) {
    const action = useAsyncAction();
    const waiting = pending || action.pending;
    return (
        <>
            <ButtonPrimitive
                className={cn(styles({ variant, size }), className)}
                {...props}
                disabled={disabled || waiting}
                aria-busy={waiting || props["aria-busy"] || undefined}
                data-pending={waiting || undefined}
                onClick={(event) => {
                    if (waiting) {
                        event.preventDefault();
                        return;
                    }
                    void action.run(() => onClick?.(event));
                }}
            >
                <span className="button-content">{children}</span>
                {waiting && <LoaderCircle className="button-spinner" size={15} aria-hidden="true" />}
            </ButtonPrimitive>
            {action.error && <span className="button-error" role="alert">{action.error}</span>}
        </>
    );
}
