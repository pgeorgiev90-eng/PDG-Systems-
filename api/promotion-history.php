<?php
declare(strict_types=1);

function pdg_prior_price(array $events, int $windowStartMs, int $campaignStartMs, int $coverageStartMs): ?int {
    if ($windowStartMs < 0 || $campaignStartMs < 0 || $coverageStartMs < 0) return null;
    if ($coverageStartMs > $windowStartMs || $windowStartMs >= $campaignStartMs) return null;
    if (!array_is_list($events)) return null;
    $prev = -1;
    foreach ($events as $e) {
        if (!is_array($e) || !isset($e['at'], $e['cents'])) return null;
        if (!is_int($e['at']) || !is_int($e['cents'])) return null;
        if ($e['at'] < 0 || $e['at'] <= $prev || $e['cents'] < 1 || $e['cents'] > 1_000_000_000) return null;
        $prev = $e['at'];
    }
    $baseline = null;
    $min = null;
    foreach ($events as $e) {
        if ($e['at'] <= $windowStartMs) {
            $baseline = $e['cents'];
        } elseif ($e['at'] < $campaignStartMs) {
            if ($baseline === null) return null;
            if ($min === null || $e['cents'] < $min) $min = $e['cents'];
        }
    }
    if ($baseline === null) return null;
    return $min === null ? $baseline : min($baseline, $min);
}
