<?php
require '/www/vendor/autoload.php';
$app = require '/www/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
if (!app()->environment('testing') || !str_contains(config('database.connections.sqlite.database'), 'admin-test')) {
    throw new RuntimeException('Refusing a non-test environment.');
}

use App\Models\Plan;
use App\Models\User;
use App\Services\TrafficResetService;
use Carbon\Carbon;

$service = app(TrafficResetService::class);
$originalNow = Carbon::getTestNow();
$originalTimezone = config('app.timezone');
$failure = null;
config(['app.timezone' => 'Asia/Shanghai']);
$cases = [
    // A 31st-day subscription resets once on November 30, then on December 31.
    ['2032-12-31', '2026-11-30 03:13:29', '2026-12-31 03:12:34'],
    ['2032-12-31', '2026-10-31 03:13:00', '2026-11-30 03:12:34'],
    ['2032-12-31', '2026-11-01 10:00:00', '2026-11-30 03:12:34'],
    ['2032-12-31', '2026-11-30 03:12:33', '2026-11-30 03:12:34'],
    ['2032-12-31', '2026-11-30 03:12:34', '2026-12-31 03:12:34'],
    ['2032-12-31', '2026-12-01 03:13:27', '2026-12-31 03:12:34'],
    ['2032-12-31', '2026-12-31 03:12:34', '2027-01-31 03:12:34'],
    ['2032-12-31', '2027-01-31 03:13:00', '2027-02-28 03:12:34'],
    ['2032-12-31', '2027-02-28 03:12:33', '2027-02-28 03:12:34'],
    ['2032-12-31', '2027-02-28 03:13:00', '2027-03-31 03:12:34'],
    ['2032-12-31', '2028-01-31 03:13:00', '2028-02-29 03:12:34'],
    ['2032-12-31', '2028-02-29 03:13:00', '2028-03-31 03:12:34'],
    ['2032-12-30', '2027-02-28 03:13:00', '2027-03-30 03:12:34'],
    ['2032-12-29', '2027-02-28 03:13:00', '2027-03-29 03:12:34'],
    ['2032-12-15', '2026-11-14 03:13:00', '2026-11-15 03:12:34'],
    ['2032-12-15', '2026-11-15 03:13:00', '2026-12-15 03:12:34'],
];
try {
    foreach ($cases as [$anchor, $at, $expected]) {
        Carbon::setTestNow(Carbon::parse($at, 'Asia/Shanghai'));
        $user = new User();
        $user->expired_at = Carbon::parse("$anchor 03:12:34", 'Asia/Shanghai')->timestamp;
        $user->setRelation('plan', new Plan(['reset_traffic_method' => Plan::RESET_TRAFFIC_MONTHLY]));
        $actual = $service->calculateNextResetTime($user);
        if ($actual?->format('Y-m-d H:i:s') !== $expected || $actual->timezoneName !== 'Asia/Shanghai') {
            throw new RuntimeException("Monthly reset for $anchor at $at: expected $expected, got $actual");
        }
    }
    $user->expired_at = null;
    if ($service->calculateNextResetTime($user) !== null) throw new RuntimeException('Perpetual traffic must not reset');
    $user->expired_at = Carbon::parse('2032-12-31', 'Asia/Shanghai')->timestamp;
    $user->setRelation('plan', new Plan(['reset_traffic_method' => Plan::RESET_TRAFFIC_NEVER]));
    if ($service->calculateNextResetTime($user) !== null) throw new RuntimeException('Disabled reset policy must remain disabled');
    echo "PASS monthly reset: short months, exact boundaries, leap February, year rollover, ordinary days and disabled policies\n";
} catch (Throwable $error) {
    $failure = $error;
} finally {
    Carbon::setTestNow($originalNow);
    config(['app.timezone' => $originalTimezone]);
}
if ($failure !== null) {
    fwrite(STDERR, $failure->getMessage() . "\n");
    exit(1);
}
