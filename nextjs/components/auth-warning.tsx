"use client";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertCircleIcon } from "lucide-react";
import { useMe } from "@/app/meContext";
import { LoginLink } from "@/components/login-link";
import { UserName } from "@/components/user-name";

/**
 * The "signed in, but cannot record matches" alert, shared by the forms. A
 * delegated account (ADR-43) gets its own wording: it can never be granted the
 * permission, so "someone must allow you" would be a dead end. The name carries
 * the icon of the account type, like every user name.
 */
export function NoEditPermissionAlert() {
    const me = useMe();
    const name = <UserName name={me.name} authType={me.authType} className="font-medium" />;

    if (me.authType === "delegated") {
        return (
            <Alert>
                <AlertCircleIcon />
                <AlertTitle>{name} — вход по доверенности, партии записывать нельзя</AlertTitle>
                <AlertDescription>
                    Записывать партии могут только аккаунты с входом через Google и правом редактирования
                </AlertDescription>
            </Alert>
        );
    }

    return (
        <Alert>
            <AlertCircleIcon />
            <AlertTitle>{name} пока не можете добавлять партии</AlertTitle>
            <AlertDescription>Кто-то должен разрешить вам доступ</AlertDescription>
        </Alert>
    );
}

/**
 * Shows an alert if the user is not logged in or lacks edit permission.
 * Returns null when the user can save matches.
 *
 * With `table` (live game-table pages) the sign-in alert is phrased for
 * tables: the game state lives on the server, so the offline-queue note about
 * results "temporarily stored in the browser" would be wrong — what matters
 * there is signing in to create and host a table.
 */
export function AuthWarning({ table = false }: { table?: boolean }) {
    const me = useMe();

    if (!me.id) {
        return (
            <Alert>
                <AlertCircleIcon />
                <AlertTitle>
                    {table
                        ? "Чтобы создать стол, выполните вход"
                        : "Для сохранения партии потребуется выполнить вход"}
                </AlertTitle>
                <AlertDescription className="flex flex-col items-start gap-2">
                    {!table && <span>Результаты временно хранятся в браузере</span>}
                    <LoginLink />
                </AlertDescription>
            </Alert>
        );
    }

    if (!me.canEdit) {
        return <NoEditPermissionAlert />;
    }

    return null;
}
