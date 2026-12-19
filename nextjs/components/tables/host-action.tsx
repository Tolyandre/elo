"use client";

import type { ReactNode } from "react";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";

/** Full-width host buttons under the table, in the three sizes the table pages use. */
const SIZE_CLASS = {
    plain: "w-full",
    md: "w-full md:h-12 md:text-base",
    lg: "w-full md:h-12 md:text-base lg:h-14 lg:text-lg",
} as const;

/** A confirm dialog in front of the action: what is about to be skipped or finished. */
export type HostActionConfirm = {
    title: string;
    description: ReactNode;
    proceedLabel: string;
};

/**
 * A host button that acts at once — or asks first when `confirm` is set
 * (players still to enter their data before the round moves on, the final
 * save). While the action is in flight the button shows a spinner and blocks
 * a second tap.
 */
export function HostAction({
    caption,
    busy,
    busyLabel,
    disabled = false,
    confirm = null,
    size = "lg",
    onProceed,
}: {
    caption: string;
    /** The action is in flight: a spinner replaces the caption. */
    busy: boolean;
    /** Text next to the spinner while the action is in flight. */
    busyLabel?: string;
    disabled?: boolean;
    confirm?: HostActionConfirm | null;
    size?: keyof typeof SIZE_CLASS;
    onProceed: () => void;
}) {
    const label = busy
        ? (busyLabel ? <><Loader2 className="h-4 w-4 animate-spin" /> {busyLabel}</> : <Loader2 className="h-5 w-5 animate-spin" />)
        : caption;
    if (!confirm) {
        return (
            <Button className={SIZE_CLASS[size]} disabled={disabled || busy} onClick={onProceed}>
                {label}
            </Button>
        );
    }
    return (
        <AlertDialog>
            <AlertDialogTrigger asChild>
                <Button className={SIZE_CLASS[size]} disabled={disabled || busy}>
                    {label}
                </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{confirm.title}</AlertDialogTitle>
                    {typeof confirm.description === "string" ? (
                        <AlertDialogDescription>{confirm.description}</AlertDialogDescription>
                    ) : (
                        <AlertDialogDescription asChild>{confirm.description}</AlertDialogDescription>
                    )}
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>Отмена</AlertDialogCancel>
                    <AlertDialogAction onClick={onProceed}>{confirm.proceedLabel}</AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
