import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import App from "./App";
import "./style.css";
import "./legacy/style.css";
import "./legacy/compact.css";
import "./dark.css";
const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            retry: (count, error: any) =>
                ![401, 403, 422].includes(error?.response?.status) && count < 1,
            refetchOnWindowFocus: false,
            staleTime: 15000,
        },
        mutations: { retry: false },
    },
});
document.documentElement.lang = "zh-CN";
document.documentElement.classList.add("dark");
document.documentElement.style.colorScheme = "dark";
try {
    localStorage.removeItem("xboard.next.theme");
} catch {
    // Theme preferences are no longer used, including when storage is disabled.
}
createRoot(document.getElementById("root")!).render(
    <StrictMode>
        <QueryClientProvider client={queryClient}>
            <App />
        </QueryClientProvider>
    </StrictMode>,
);
