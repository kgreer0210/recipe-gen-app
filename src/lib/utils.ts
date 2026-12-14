import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// tailwind-merge 3.7.2 went back to the Tailwind CSS v3 rule where any font
// size (like `text-lg`) removes an earlier `leading-*` class. This app runs
// Tailwind CSS v4, where that `leading-*` class still applies, so opt into the
// v4 behavior as the tailwind-merge docs describe ("Font sizes and `leading-*`
// classes"). A font size with a line-height modifier (`text-lg/7`) still
// replaces `leading-*`. Drop this override once tailwind-merge 4 makes it the
// default.
const twMerge = extendTailwindMerge({
    override: {
        conflictingClassGroups: {
            "font-size": [],
        },
    },
});

export function cn(...inputs: ClassValue[]) {
    return twMerge(clsx(inputs));
}
