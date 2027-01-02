<?php declare(strict_types=1);

function pdg_promotion_dates(string $from, string $until): array {
    $tz = new DateTimeZone('Europe/Sofia');
    $parse = function (string $s) use ($tz): DateTimeImmutable {
        $d = DateTimeImmutable::createFromFormat('!Y-m-d', $s, $tz);
        if (!$d || $d->format('Y-m-d') !== $s)
            throw new InvalidArgumentException("Invalid date: $s");
        return $d;
    };

    $start = $parse($from);
    $end   = $parse($until);

    $minStart = new DateTimeImmutable('2000-01-01', $tz);
    if ($start < $minStart || $end < $minStart)
        throw new InvalidArgumentException('Dates must be >= 2000-01-01');

    // end is exclusive local midnight, must be at least one day after from
    if ($end <= $start)
        throw new InvalidArgumentException('until must be after from');

    // compute max allowed end: next month's first day clamped to start's day
    $nextMonth = $start->modify('first day of +1 month');
    $daysInNext = (int)$nextMonth->format('t');
    $maxDay = min((int)$start->format('j'), $daysInNext);
    $maxEnd = $nextMonth->setDate(
        (int)$nextMonth->format('Y'),
        (int)$nextMonth->format('m'),
        $maxDay
    );

    if ($end > $maxEnd)
        throw new InvalidArgumentException('until exceeds one calendar month after from');

    $windowStart = $start->sub(new DateInterval('P30D'));

    return [
        'startMs'       => $start->getTimestamp() * 1000,
        'endMs'         => $end->getTimestamp() * 1000,
        'windowStartMs' => $windowStart->getTimestamp() * 1000,
    ];
}
