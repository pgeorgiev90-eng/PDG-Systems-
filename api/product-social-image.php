<?php
declare(strict_types=1);

$asset = $_GET['asset'] ?? '';
$assets = realpath(dirname(__DIR__).'/assets');
$path = is_string($asset) && preg_match('~^/assets/(?:[a-z0-9_-]+/)*[a-z0-9_.-]+\.(?:jpe?g|png|gif|webp)$~iD', $asset)
    ? realpath(dirname(__DIR__).$asset) : false;

if (!$assets || !$path || !str_starts_with($path, $assets.DIRECTORY_SEPARATOR) || !is_file($path)) {
    http_response_code(404);
    exit;
}

$size = @getimagesize($path);
if (!$size || !in_array($size[2], [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_GIF, IMAGETYPE_WEBP], true)
    || $size[0] * $size[1] > 16000000 || filesize($path) > 8000000) {
    http_response_code(404);
    exit;
}

$source = function_exists('imagecreatefromstring') ? @imagecreatefromstring(file_get_contents($path)) : false;
if (!$source) {
    header('Location: '.$asset, true, 302);
    exit;
}

$canvas = imagecreatetruecolor(1200, 630);
imagefill($canvas, 0, 0, imagecolorallocate($canvas, 255, 255, 255));
$scale = min(1000 / $size[0], 510 / $size[1], 3);
$width = max(1, (int)round($size[0] * $scale));
$height = max(1, (int)round($size[1] * $scale));
imagecopyresampled($canvas, $source, intdiv(1200 - $width, 2), intdiv(630 - $height, 2), 0, 0,
    $width, $height, $size[0], $size[1]);

header('Content-Type: image/jpeg');
header('Cache-Control: public, max-age=86400');
header('X-Content-Type-Options: nosniff');
imagejpeg($canvas, null, 92);
