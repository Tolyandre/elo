"use client";

import { useState, useEffect } from 'react';
import { deploymentKey } from "@/lib/deployment";

/**
 * @param key          Local storage key
 * @param initialValue Default value if key is not found
 * @returns [value, setValue]
 */
export function useLocalStorage<T>(
    key: string,
    initialValue: T
): [T, (value: T) => void] {
    const [state, setInternalState] = useState<T>(initialValue);
    const storageKey = deploymentKey(key);

    useEffect(() => {
        const stored = localStorage.getItem(storageKey);
        if (stored !== null) {
            try {
                // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR-safe hydration: localStorage is only available after mount
                setInternalState(JSON.parse(stored));
            } catch {
            }
        }
    }, [storageKey]);

    const setState = (value: T) => {
        localStorage.setItem(storageKey, JSON.stringify(value));
        setInternalState(value);
    };

    return [state, setState];
}
