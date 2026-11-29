import type { StatusTone } from "./types";

export const orderStatusTones: Record<string, StatusTone> = {
    "0": "orange",
    "1": "blue",
    "2": "gray",
    "3": "green",
    "4": "purple",
};
export const commissionStatusTones: Record<string, StatusTone> = {
    "0": "orange",
    "1": "blue",
    "2": "green",
    "3": "gray",
};
export const giftStatusTones: Record<string, StatusTone> = {
    "0": "green",
    "1": "blue",
    "2": "orange",
    "3": "gray",
};
export const machineStatusTones = {
    online: "green",
    offline: "red",
    inactive: "gray",
    never: "orange",
} satisfies Record<string, StatusTone>;
