"use client";

import type { ComponentType, ReactNode } from "react";
import { QrCode } from "lucide-react";
import { SiGoogle } from "@icons-pack/react-simple-icons";
import type { AuthType } from "@/app/api";
import { cn } from "@/lib/utils";

type IconProps = { className?: string; "aria-hidden"?: boolean | "true" | "false" };

// How an account authenticates (ADR-43), and the icon that marks it: the
// Google "G" for a provider account, a QR code for a delegated one (issued by
// QR code, vouched for by another user). Another provider adds a row here.
// The sizes are relative to the name's font: the brand glyph fills its box,
// lucide's does not, so the QR code gets a larger box to read the same.
const AUTH_TYPE_META: Record<AuthType, { label: string; size: string; Icon: ComponentType<IconProps> }> = {
    google: { label: "Вход через Google", size: "h-[1.1em] w-[1.1em]", Icon: (props) => <SiGoogle title="" {...props} /> },
    delegated: { label: "Вход по QR-коду, по доверенности", size: "h-[1.3em] w-[1.3em]", Icon: QrCode },
};

/** Narrows an untyped wire value (an SSE payload field) to an auth type. */
export function toAuthType(raw: unknown): AuthType | undefined {
    return raw === "google" || raw === "delegated" ? raw : undefined;
}

/** The icon of an account's auth type, with the type as its accessible name. */
export function AuthTypeIcon({ authType, className }: { authType: AuthType; className?: string }) {
    const { label, size, Icon } = AUTH_TYPE_META[authType];
    return (
        <span className={cn("inline-flex shrink-0 items-center", className)} role="img" aria-label={label} title={label}>
            <Icon className={cn(size, "align-middle")} aria-hidden />
        </span>
    );
}

/**
 * A user's name preceded by the icon of its account type — use at every place
 * a user name is shown (ADR-43), so a delegated "<player> по доверенности
 * <user>" is told apart from a Google account at a glance.
 */
export function UserName({
    name,
    authType,
    className,
}: {
    name: ReactNode;
    authType?: AuthType | null;
    className?: string;
}) {
    return (
        <span className={cn("inline-flex min-w-0 items-center gap-1", className)}>
            {authType && <AuthTypeIcon authType={authType} />}
            {/* Names wrap rather than truncate: a delegated one («<player> по
                доверенности <granter>») is long, and the menu item, the audit
                row and the admin lists all have room below, not beside. */}
            <span className="min-w-0 break-words">{name}</span>
        </span>
    );
}
