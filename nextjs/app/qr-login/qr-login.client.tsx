"use client";

import React, { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { redeemInvitePromise, getMePromise, ApiError, EloWebServiceBaseUrl, type User } from '../api';
import { useMe } from '../meContext';
import { PageHeader } from '@/app/pageHeaderContext';
import { PageContainer } from '@/components/page-container';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { AlertCircleIcon } from 'lucide-react';
import { ErrorAlert } from '@/components/error-alert';
import { LoadingRows } from '@/components/loading-rows';

type State =
    | { kind: 'working' }
    // 410: the code is unknown, spent or expired — a new one is needed.
    | { kind: 'invalid' }
    | { kind: 'cookieBlocked' }
    | { kind: 'failed'; message: string };

// The QR link carries the invite token as ?t= (lib/login-url.ts).
const TOKEN_PARAM = 't';

// The page a QR-code link opens (ADR-43): it redeems the token for a session
// and lands the newcomer in the community the code was issued under. It
// mirrors the OAuth callback page: the API sets the session cookie on its own
// domain, so the session is verified before navigating, and a browser that
// drops the cross-site cookie is told so.
export default function QrLoginClient() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const me = useMe();
    const ran = useRef(false);
    const [state, setState] = useState<State>({ kind: 'working' });
    // Read during render: a link without a token is known before any effect.
    const token = searchParams?.get(TOKEN_PARAM) ?? '';

    useEffect(() => {
        if (ran.current) return;
        ran.current = true;

        if (!token) return;

        const toastId = toast.loading('Выполняем вход…', { position: 'top-center' });

        (async () => {
            try {
                const invite = await redeemInvitePromise(token);
                // The code is consumed and the cookie was sent, but the cookie
                // lives on the API domain — cross-site to this mirror. Strict
                // browsers drop it silently, so verify the session really took
                // before navigating; getMePromise is undefined only on a
                // definitive 401.
                let user: User | undefined;
                let checkFailed = false;
                try {
                    user = await getMePromise();
                } catch {
                    // Transient failure — session state unknown; proceed and
                    // let meContext show it.
                    checkFailed = true;
                }

                if (!checkFailed && !user) {
                    toast.error('Браузер не сохранил cookie авторизации', { id: toastId, position: 'top-center' });
                    setState({ kind: 'cookieBlocked' });
                    return;
                }

                toast.success('Вход выполнен', { id: toastId, position: 'top-center' });
                // The invite names the granter's community: the tenant arrives
                // through the scanned link, like any deep link (ADR-36), and
                // the tenant scope stores it from the URL.
                router.push(invite.tenant_id ? `/?tenant=${invite.tenant_id}` : '/');
                me.invalidate();
            } catch (err) {
                if (err instanceof ApiError && err.status === 410) {
                    toast.error('QR-код недействителен', { id: toastId, position: 'top-center' });
                    setState({ kind: 'invalid' });
                    return;
                }
                const message = err instanceof Error ? err.message : String(err);
                toast.error('Не удалось выполнить вход', { id: toastId, description: message, position: 'top-center' });
                setState({ kind: 'failed', message });
            }
        })();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
        <PageContainer width="narrow">
            <PageHeader title="Вход по QR-коду" />
            {state.kind === 'working' && !token && (
                <Alert variant="destructive">
                    <AlertCircleIcon />
                    <AlertTitle>В ссылке нет кода</AlertTitle>
                    <AlertDescription>
                        Отсканируйте QR-код целиком — ссылка должна открыться из камеры телефона.
                    </AlertDescription>
                </Alert>
            )}
            {state.kind === 'working' && token && <LoadingRows count={3} />}
            {state.kind === 'invalid' && (
                <Alert variant="destructive">
                    <AlertCircleIcon />
                    <AlertTitle>QR-код недействителен</AlertTitle>
                    <AlertDescription>
                        Код уже использован или время его действия истекло. Попросите того, кто выдал доступ,
                        показать новый код.
                    </AlertDescription>
                </Alert>
            )}
            {state.kind === 'cookieBlocked' && (
                <Alert variant="warning">
                    <AlertCircleIcon />
                    <AlertTitle>Вход выполнен, но браузер не сохранил cookie авторизации</AlertTitle>
                    <AlertDescription>
                        Сервер авторизации работает на другом домене ({new URL(EloWebServiceBaseUrl).hostname}), и
                        усиленная защита от отслеживания (например, в Firefox или Opera) блокирует его cookie как
                        сторонние. Разрешите cookie для этого домена в настройках браузера и попросите новый
                        QR-код — этот уже использован.
                    </AlertDescription>
                </Alert>
            )}
            {state.kind === 'failed' && <ErrorAlert message={state.message} />}
        </PageContainer>
    );
}
