"use client";

import type { ComponentType } from "react";
import { Button } from "@/components/ui/button";
import { formatPoints } from "./scoring";
import {
    FirstMateIcon,
    GreenEightIcon,
    GreenFourteenIcon,
    GreenSevenIcon,
    JollyRogerEightIcon,
    JollyRogerFourteenIcon,
    JollyRogerSevenIcon,
    KrakenIcon,
    LootIcon,
    MermaidIcon,
    PirateIcon,
    PurpleEightIcon,
    PurpleFourteenIcon,
    PurpleSevenIcon,
    SkullKingIcon,
    SpottedStingrayIcon,
    WhiteWhaleIcon,
    YellowEightIcon,
    YellowFourteenIcon,
    YellowSevenIcon,
    type IconProps,
} from "./skull-king-icons";

/** A card that earns a bonus when its captor meets their plan, and the icon that shows it. */
export interface BonusCard {
    /** How the button's label and tooltip name it. */
    name: string;
    Icon: ComponentType<IconProps>;
}

/** Every bonus of a met plan, least to most: its points and the cards that earn it. */
export const BONUS_KINDS: readonly { value: number; cards: readonly BonusCard[] }[] = [
    {
        value: -5,
        cards: [
            { name: "жёлтая 7", Icon: YellowSevenIcon },
            { name: "зелёная 7", Icon: GreenSevenIcon },
            { name: "фиолетовая 7", Icon: PurpleSevenIcon },
            { name: "чёрная 7", Icon: JollyRogerSevenIcon },
        ],
    },
    {
        value: 5,
        cards: [
            { name: "жёлтая 8", Icon: YellowEightIcon },
            { name: "зелёная 8", Icon: GreenEightIcon },
            { name: "фиолетовая 8", Icon: PurpleEightIcon },
            { name: "чёрная 8", Icon: JollyRogerEightIcon },
        ],
    },
    {
        value: 10,
        cards: [
            { name: "жёлтая 14", Icon: YellowFourteenIcon },
            { name: "зелёная 14", Icon: GreenFourteenIcon },
            { name: "фиолетовая 14", Icon: PurpleFourteenIcon },
        ],
    },
    {
        value: 20,
        cards: [
            { name: "русалка", Icon: MermaidIcon },
            { name: "добыча", Icon: LootIcon },
            { name: "чёрная 14 (Весёлый Роджер)", Icon: JollyRogerFourteenIcon },
            { name: "кракен", Icon: KrakenIcon },
            { name: "белый кит", Icon: WhiteWhaleIcon },
            { name: "пятнистый скат", Icon: SpottedStingrayIcon },
        ],
    },
    { value: 30, cards: [{ name: "пират", Icon: PirateIcon }, { name: "первый помощник", Icon: FirstMateIcon }] },
    { value: 40, cards: [{ name: "Король Черепов", Icon: SkullKingIcon }] },
];

/**
 * The bonus of a met plan: a button per bonus, showing the cards that earn
 * it, and the reset. A press adds the button's bonus to `value` — a 7 is the
 * one card that takes points away.
 */
export function BonusButtons({
    value,
    onChange,
    disabled = false,
}: {
    value: number;
    onChange: (value: number) => void;
    disabled?: boolean;
}) {
    return (
        <div className="flex flex-wrap gap-2">
            {BONUS_KINDS.map(({ value: bonus, cards }) => {
                // The value is the visible caption; the cards are what the
                // icons stand for, so they go into the name and the tooltip.
                const label = cards.length > 0
                    ? `${formatPoints(bonus)}: ${cards.map((card) => card.name).join(", ")}`
                    : undefined;
                return (
                    <Button
                        key={bonus}
                        variant="outline"
                        disabled={disabled}
                        aria-label={label}
                        title={label}
                        className="gap-1.5 md:h-12 md:min-w-[3.5rem] md:text-base lg:h-14 lg:min-w-[4rem] lg:text-lg"
                        onClick={() => onChange(value + bonus)}
                    >
                        {cards.map(({ name, Icon }) => (
                            <Icon key={name} aria-hidden="true" className="size-6 md:size-7 lg:size-8" />
                        ))}
                        {formatPoints(bonus)}
                    </Button>
                );
            })}
            <Button
                variant="ghost"
                disabled={disabled}
                className="md:h-12 md:text-base lg:h-14 lg:text-lg"
                onClick={() => onChange(0)}
            >
                Сбросить
            </Button>
        </div>
    );
}
