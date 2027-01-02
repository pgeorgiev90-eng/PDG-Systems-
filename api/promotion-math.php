<?php

declare(strict_types=1);

function pdg_promotion_price(int $base, string $mode, int $value): int
{
    if ($base <= 0 || $base > 1000000000) {
        throw new InvalidArgumentException('Invalid base.');
    }
    if ($value <= 0 || $value > 1000000000) {
        throw new InvalidArgumentException('Invalid value.');
    }

    $result = match ($mode) {
        'amount' => $base - $value,
        'percent' => (function () use ($base, $value): int {
            if ($value < 1 || $value > 10000) {
                throw new InvalidArgumentException('Invalid percent value.');
            }
            return $base - intdiv($base * $value + 5000, 10000);
        })(),
        'target' => $value,
        default => throw new InvalidArgumentException('Invalid mode.'),
    };

    if ($result <= 0 || $result >= $base) {
        throw new InvalidArgumentException('Result out of bounds.');
    }

    return $result;
}
