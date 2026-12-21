'use client';

import React, { Suspense } from 'react';
import QrLoginClient from './qr-login.client';

// Wrap the client component in Suspense to satisfy Next.js requirements
// (useSearchParams must sit below a Suspense boundary on a static export).
export default function QrLoginPage() {
    return (
        <Suspense>
            <QrLoginClient />
        </Suspense>
    );
}
