<?php
declare(strict_types=1);
require __DIR__ . '/../api/promotion-math.php';

$valid = [
    [[10000, 'amount', 2500], 7500],
    [[10000, 'percent', 1000], 9000],
    [[10000, 'target', 3000], 3000],
    [[101, 'percent', 5000], 50],
];

foreach ($valid as [$args, $expected]) {
    $result = pdg_promotion_price(...$args);
    if ($result !== $expected) {
        throw new RuntimeException(
            "Expected $expected, got $result for [" . implode(',', $args) . ']'
        );
    }
}

$invalid = [
    [100, 'percent', 1],
    [5000, 'percent', 10000],
    [1000, 'bad', 100],
    [1000000001, 'amount', 100],
    [500, 'target', 500],
    [1000, 'amount', 1000],
    [1000, 'percent', 10001],
];

foreach ($invalid as $args) {
    try {
        pdg_promotion_price(...$args);
        throw new RuntimeException(
            'Expected InvalidArgumentException for [' . implode(',', $args) . ']'
        );
    } catch (InvalidArgumentException $e) {
        // expected
    }
}

echo "PROMOTIONS_MATH_OK";
