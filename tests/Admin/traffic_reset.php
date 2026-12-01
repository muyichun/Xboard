<?php
require '/www/vendor/autoload.php';
$app = require '/www/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
if (!app()->environment('testing') || !str_contains(config('database.connections.sqlite.database'), 'admin-test')) {
    throw new RuntimeException('Refusing a non-test environment.');
}

use App\Models\Plan;
use App\Models\User;
use App\Models\TrafficResetLog;
use App\Services\TrafficResetService;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;

$service = app(TrafficResetService::class);
$originalNow = Carbon::getTestNow();
$originalTimezone = config('app.timezone');
$failure = null;
$transaction = false;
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

    DB::beginTransaction();
    $transaction = true;
    Carbon::setTestNow(Carbon::parse('2026-12-01 03:13:27', 'Asia/Shanghai'));
    $user = User::findOrFail(3);
    $user->plan->update(['reset_traffic_method' => Plan::RESET_TRAFFIC_MONTHLY]);
    $lastReset = Carbon::parse('2026-11-30 03:13:29', 'Asia/Shanghai')->timestamp;
    $user->update([
        'u' => 12345, 'd' => 67890, 'last_reset_at' => $lastReset,
        // Eligibility uses the real clock; the scheduling calculation uses the frozen clock.
        'next_reset_at' => time() - 1, 'reset_count' => 5, 'banned' => 0,
        'expired_at' => Carbon::parse('2099-12-31 03:12:34', 'Asia/Shanghai')->timestamp,
    ]);
    $logCount = TrafficResetLog::where('user_id', $user->id)->count();
    if ($service->checkAndReset($user, TrafficResetLog::SOURCE_CRON)) throw new RuntimeException('A stale short-month schedule reset traffic twice');
    $user->refresh();
    if ($user->u !== 12345 || $user->d !== 67890 || $user->reset_count !== 5 || $user->last_reset_at !== $lastReset
        || $user->next_reset_at !== Carbon::parse('2026-12-31 03:12:34', 'Asia/Shanghai')->timestamp
        || TrafficResetLog::where('user_id', $user->id)->count() !== $logCount) {
        throw new RuntimeException('Stale schedule correction changed counters or reset history');
    }
    Carbon::setTestNow(Carbon::parse('2026-12-31 03:13:29', 'Asia/Shanghai'));
    $user->update(['next_reset_at' => time() - 1]);
    if (!$service->checkAndReset($user, TrafficResetLog::SOURCE_CRON)) throw new RuntimeException('A legitimate monthly reset was skipped');
    $user->refresh();
    if ($user->u !== 0 || $user->d !== 0 || $user->reset_count !== 6
        || $user->next_reset_at !== Carbon::parse('2027-01-31 03:12:34', 'Asia/Shanghai')->timestamp) {
        throw new RuntimeException('Legitimate reset counters or next date are incorrect');
    }
    $user->update(['u' => 100, 'd' => 200]);
    if (!$service->performReset($user, TrafficResetLog::SOURCE_ORDER) || $user->fresh()->getTotalUsedTraffic() !== 0) {
        throw new RuntimeException('Explicit purchased reset must still work');
    }
    echo "PASS monthly reset: short months, leap February, year rollover, stale schedule preservation, legitimate cycles and purchased resets\n";
} catch (Throwable $error) {
    $failure = $error;
} finally {
    if ($transaction) DB::rollBack();
    Carbon::setTestNow($originalNow);
    config(['app.timezone' => $originalTimezone]);
}
if ($failure !== null) {
    fwrite(STDERR, $failure->getMessage() . "\n");
    exit(1);
}
