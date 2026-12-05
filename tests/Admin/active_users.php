<?php
// Run only in the disposable admin fixture; never mutate a live database.
require '/www/vendor/autoload.php';
$app = require '/www/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
if (!app()->environment('testing') || !str_contains(config('database.connections.sqlite.database'), 'admin-test')) {
    throw new RuntimeException('Refusing a non-test environment.');
}

use App\Http\Controllers\V2\Admin\StatController;
use App\Models\{Plan, User};
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

function activeCheck(bool $ok, string $message): void {
    if (!$ok) throw new RuntimeException($message);
}
DB::beginTransaction();
try {
    // An existing hidden/off-sale plan remains valid for its subscribers.
    $plan = Plan::create(['name' => '有效用户测试套餐', 'transfer_enable' => 100, 'show' => 0, 'sell' => 0]);
    $stats = fn () => app(StatController::class)->getStats()['data'];
    $baseline = $stats();
    $active = $baseline['activeUsers'];
    $total = $baseline['totalUsers'];
    $cases = [
        'valid subscription' => [[], true],
        'long-term subscription' => [['expired_at' => null], true],
        'one byte remaining' => [['u' => 40, 'd' => 59], true],
        'no plan' => [['plan_id' => null], false],
        'no plan and no expiry' => [['plan_id' => null, 'expired_at' => null], false],
        'deleted plan' => [['plan_id' => $plan->id + 1000000], false],
        'expired subscription' => [['expired_at' => time() - 60], false],
        'zero expiry' => [['expired_at' => 0], false],
        'banned subscription' => [['banned' => 1], false],
        'banned long-term subscription' => [['banned' => 1, 'expired_at' => null], false],
        'exactly exhausted' => [['u' => 40, 'd' => 60], false],
        'over quota' => [['u' => 40, 'd' => 61], false],
        'no quota' => [['transfer_enable' => 0, 'u' => 0, 'd' => 0], false],
        'long-term exhausted' => [['expired_at' => null, 'u' => 40, 'd' => 60], false],
    ];
    foreach ($cases as $name => [$overrides, $available]) {
        $user = User::create(array_replace([
            'email' => Str::random(16) . '@admin-test.invalid', 'password' => 'fixture-only',
            'uuid' => Str::uuid()->toString(), 'token' => Str::random(32),
            'plan_id' => $plan->id, 'expired_at' => time() + 3600,
            'banned' => 0, 'transfer_enable' => 100, 'u' => 10, 'd' => 20,
        ], $overrides));
        $before = $user->fresh()->getAttributes();
        $active += (int) $available;
        $total++;
        $result = $stats();
        activeCheck($result['activeUsers'] === $active, $name . ': effective count');
        activeCheck($result['totalUsers'] === $total, $name . ': total still includes all accounts');
        activeCheck($user->fresh()->getAttributes() === $before, $name . ': statistics must not modify user data');
    }
    echo 'PASS effective-user statistics: ' . count($cases) . " eligibility cases; total count and user data unchanged\n";
} finally {
    DB::rollBack();
}
