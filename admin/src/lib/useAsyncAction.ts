import { useRef, useState } from "react";
import { errorMessage } from "./utils";

// Lock synchronously: state alone cannot prevent two clicks in the same frame.
export function useAsyncAction() {
    const locked = useRef(false);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState("");
    function run(action: () => unknown) {
        if (locked.current) return;
        locked.current = true;
        setError("");
        try {
            const result = action();
            if (result && typeof (result as PromiseLike<unknown>).then === "function") {
                setPending(true);
                return Promise.resolve(result)
                    .catch((e) => setError(errorMessage(e)))
                    .finally(() => {
                        locked.current = false;
                        setPending(false);
                    });
            }
            locked.current = false;
        } catch (e) {
            locked.current = false;
            setError(errorMessage(e));
        }
    }
    return { run, pending, error };
}
