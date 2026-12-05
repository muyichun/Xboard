<?php

// Deterministic clocks for legacy time() calls; only loaded in the isolated test process.
namespace App\Models { function time(): int { return \Carbon\Carbon::now()->timestamp; } }
namespace App\Services { function time(): int { return \Carbon\Carbon::now()->timestamp; } }
namespace {
require '/www/vendor/autoload.php';
$app = require '/www/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
if (!app()->environment('testing') || !str_contains(config('database.connections.sqlite.database'), 'admin-test-cycle')) {
    throw new RuntimeException('Refusing a non-isolated test database.');
}

use App\Models\Order;
use App\Models\Plan;
use App\Models\TrafficResetLog;
use App\Models\User;
use App\Services\OrderService;
use App\Services\TrafficResetService;
use Carbon\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

Bus::fake();
config(['app.timezone' => 'Asia/Shanghai']);
admin_setting(['new_order_event_id' => 0, 'change_order_event_id' => 0, 'renew_order_event_id' => 0, 'reset_traffic_method' => 1]);
$checks = 0;
function check($actual, $expected, string $message): void {
    global $checks;
    if ($actual !== $expected) throw new RuntimeException($message . ': ' . json_encode([$actual, $expected]));
    $checks++;
}
function ts(string $at): int { return Carbon::parse($at, 'Asia/Shanghai')->timestamp; }
function clockAt(string $at): void { Carbon::setTestNow(Carbon::parse($at, 'Asia/Shanghai')); }
function fixture(Plan $plan, ?string $expiry = null): User {
    return User::create([
        'email' => Str::uuid().'@cycle-test.invalid', 'password' => 'test-only',
        'uuid' => Str::uuid()->toString(), 'token' => Str::random(32),
        'plan_id' => $plan->id, 'group_id' => $plan->group_id,
        'expired_at' => $expiry === null ? null : ts($expiry),
        'u' => 80 * 1073741824, 'd' => 20 * 1073741824,
        'transfer_enable' => 100 * 1073741824, 'banned' => 0, 'reset_count' => 0,
    ]);
}
function openOrder(User $user, Plan $plan, string $period, int $type): Order {
    $order = Order::create([
        'user_id' => $user->id, 'plan_id' => $plan->id, 'period' => $period,
        'type' => $type, 'status' => Order::STATUS_PROCESSING,
        'trade_no' => Str::uuid()->toString(), 'total_amount' => 5500,
        'paid_at' => Carbon::now()->timestamp,
    ]);
    (new OrderService($order))->open();
    $user->refresh();
    return $order->fresh();
}
$long = Plan::create(['name' => 'Long traffic', 'transfer_enable' => 100, 'reset_traffic_method' => 2]);
$monthly = Plan::create(['name' => 'Monthly traffic', 'transfer_enable' => 300, 'reset_traffic_method' => 1]);
$reset = app(TrafficResetService::class);

// The reported Nov 30 upgrade, including old usage and persisted scheduling.
clockAt('2026-11-30 18:19:32');
$user = fixture($long);
$order = openOrder($user, $monthly, 'quarterly', Order::TYPE_UPGRADE);
check($user->expired_at, ts('2027-02-28 18:19:32'), 'Quarter expiry clamps February');
check($user->traffic_reset_anchor_at, ts('2026-11-30 18:19:32'), 'Opening anchor persisted');
check($user->next_reset_at, ts('2026-12-30 18:19:32'), 'First full monthly cycle');
check($user->u + $user->d, 0, 'Perpetual usage cleared even without extra upgrade event');
check($user->transfer_enable, 300 * 1073741824, 'New quota');
check($order->status, Order::STATUS_COMPLETED, 'Order completed');
$user->update(['u' => 123, 'd' => 456]);
$state = $user->fresh()->getAttributes();
(new OrderService($order))->open();
check($user->fresh()->getAttributes(), $state, 'Duplicate order opening does not reset or extend');
clockAt('2026-12-02 18:20:18');
check($reset->checkAndReset($user->fresh(), TrafficResetLog::SOURCE_CRON), false, 'No two-day reset');
clockAt('2026-12-30 18:19:31');
check($reset->checkAndReset($user->fresh(), TrafficResetLog::SOURCE_CRON), false, 'Not before opening time');
clockAt('2026-12-30 18:19:32');
check($reset->checkAndReset($user->fresh(), TrafficResetLog::SOURCE_CRON), true, 'Reset at exact due time');
check($user->fresh()->next_reset_at, ts('2027-01-30 18:19:32'), 'Next month retains day 30');

// Day 31 -> short month -> day 31, preserving the time and not double-resetting.
clockAt('2027-01-31 00:10:12');
$u31 = fixture($long);
openOrder($u31, $monthly, 'quarter_price', Order::TYPE_UPGRADE);
check($u31->expired_at, ts('2027-04-30 00:10:12'), 'Legacy period uses local time without overflow');
check($u31->next_reset_at, ts('2027-02-28 00:10:12'), 'February clamps day 31');
clockAt('2027-02-28 00:10:12');
check($reset->checkAndReset($u31->fresh(), TrafficResetLog::SOURCE_CRON), true, 'February reset');
check($u31->fresh()->next_reset_at, ts('2027-03-31 00:10:12'), 'March restores day 31');
$u31->refresh()->update(['u' => 111, 'd' => 222, 'next_reset_at' => ts('2027-03-01 00:10:12')]);
clockAt('2027-03-01 00:11:00');
check($reset->checkAndReset($u31->fresh(), TrafficResetLog::SOURCE_CRON), false, 'Stale duplicate schedule suppressed');
check($u31->fresh()->u + $u31->fresh()->d, 333, 'Stale schedule preserves usage');
check($u31->fresh()->next_reset_at, ts('2027-03-31 00:10:12'), 'Stale schedule repaired to anchor');

foreach ([
    ['2027-12-31 23:59:59', 'quarterly', '2028-03-31 23:59:59', '2028-01-31 23:59:59'],
    ['2028-01-31 08:00:01', 'quarterly', '2028-04-30 08:00:01', '2028-02-29 08:00:01'],
    ['2028-02-29 08:00:01', 'yearly', '2029-02-28 08:00:01', '2028-03-29 08:00:01'],
    ['2027-04-15 17:18:19', 'half_yearly', '2027-10-15 17:18:19', '2027-05-15 17:18:19'],
] as [$at, $period, $expiry, $next]) {
    clockAt($at);
    $u = fixture($long);
    openOrder($u, $monthly, $period, Order::TYPE_NEW_PURCHASE);
    check($u->expired_at, ts($expiry), 'Calendar expiry '.$at);
    check($u->next_reset_at, ts($next), 'Calendar reset '.$at);
}

// Renewal after a clamped month must restore the original expiry day as well.
clockAt('2027-01-31 18:00:00');
$renew = fixture($long);
openOrder($renew, $monthly, 'monthly', Order::TYPE_UPGRADE);
$anchor = $renew->traffic_reset_anchor_at;
clockAt('2027-02-15 12:00:00');
$renew->update(['u' => 321, 'd' => 654]);
openOrder($renew, $monthly, 'monthly', Order::TYPE_RENEWAL);
check($renew->expired_at, ts('2027-03-31 18:00:00'), 'Renewal restores expiry day 31');
check($renew->traffic_reset_anchor_at, $anchor, 'Renewal retains anchor');
check($renew->next_reset_at, ts('2027-02-28 18:00:00'), 'Renewal does not postpone current reset');
check($renew->u + $renew->d, 975, 'Ordinary renewal preserves usage');
clockAt('2027-02-20 16:30:00');
$other = Plan::create(['name'=>'Other monthly','transfer_enable'=>500,'reset_traffic_method'=>1]);
openOrder($renew, $other, 'quarterly', Order::TYPE_UPGRADE);
check($renew->traffic_reset_anchor_at, ts('2027-02-20 16:30:00'), 'Upgrade starts a new cycle');
check($renew->next_reset_at, ts('2027-03-20 16:30:00'), 'Upgrade reset follows new opening');
clockAt('2027-06-05 10:00:00');
openOrder($renew, $other, 'quarterly', Order::TYPE_NEW_PURCHASE);
check($renew->traffic_reset_anchor_at, ts('2027-06-05 10:00:00'), 'Expired subscription starts new cycle');

// Manual/purchased resets do not move the billing anchor; perpetual purchase clears it.
clockAt('2027-06-10 12:00:00');
$reset->performReset($renew, TrafficResetLog::SOURCE_MANUAL);
check($renew->fresh()->next_reset_at, ts('2027-07-05 10:00:00'), 'Manual reset preserves cycle');
openOrder($renew, $other, 'reset_traffic', Order::TYPE_RESET_TRAFFIC);
check($renew->next_reset_at, ts('2027-07-05 10:00:00'), 'Purchased reset preserves cycle');
openOrder($renew, $long, 'onetime', Order::TYPE_UPGRADE);
check($renew->traffic_reset_anchor_at, null, 'Perpetual purchase clears anchor');
check($renew->next_reset_at, null, 'Perpetual plan has no automatic reset');

// Calendar and disabled policies remain independent of the opening anchor.
clockAt('2027-01-31 18:00:00');
$calendar = new Plan(['reset_traffic_method' => 0]);
$u31->setRelation('plan', $calendar);
check($reset->calculateNextResetTime($u31)->timestamp, ts('2027-02-01 00:00:00'), 'Calendar reset does not skip February');
$u31->setRelation('plan', new Plan(['reset_traffic_method' => 2]));
check($reset->calculateNextResetTime($u31), null, 'Never-reset plan unchanged');
$u31->setRelation('plan', new Plan(['reset_traffic_method' => null]));
check($reset->calculateNextResetTime($u31)->timestamp, ts('2027-02-28 00:10:12'), 'System monthly policy uses anchor');

// A historical fixture matching the reported case: preview, reconcile, repeat, reject ambiguity.
clockAt('2026-12-06 02:00:00');
$legacy = fixture($monthly, '2027-03-02 18:19:32');
$legacy->update(['last_reset_at'=>ts('2026-12-02 18:20:18'), 'next_reset_at'=>ts('2027-01-02 18:19:32'), 'reset_count'=>7]);
$legacyOrder = Order::create(['user_id'=>$legacy->id, 'plan_id'=>$monthly->id, 'period'=>'quarterly', 'type'=>3,
    'status'=>3, 'trade_no'=>Str::uuid()->toString(), 'total_amount'=>5500, 'paid_at'=>ts('2026-11-30 18:19:32')]);
TrafficResetLog::create(['user_id'=>$legacy->id,'reset_type'=>'monthly','reset_time'=>'2026-11-30 18:19:32',
    'old_total'=>107581534226,'trigger_source'=>'order']);
$before = $legacy->fresh()->getAttributes();
$logCount = TrafficResetLog::where('user_id',$legacy->id)->count();
check(Artisan::call('reset:traffic-anchor', ['user_id'=>$legacy->id,'order_id'=>$legacyOrder->id]), 0, 'Preview succeeds');
check($legacy->fresh()->getAttributes(), $before, 'Preview makes no changes');
check(Artisan::call('reset:traffic-anchor', ['user_id'=>$legacy->id,'order_id'=>$legacyOrder->id,'--apply'=>true]), 0, 'Reconciliation succeeds');
$after = $legacy->fresh()->getAttributes();
check($after['traffic_reset_anchor_at'], ts('2026-11-30 18:19:32'), 'History restores opening anchor');
check($after['next_reset_at'], ts('2026-12-30 18:19:32'), 'History fixes next reset');
unset($before['traffic_reset_anchor_at'], $before['next_reset_at'], $after['traffic_reset_anchor_at'], $after['next_reset_at']);
check($after, $before, 'Reconciliation preserves expiry, usage, counters and timestamps');
check(TrafficResetLog::where('user_id',$legacy->id)->count(), $logCount, 'Reconciliation adds no reset log');
check(Artisan::call('reset:traffic-anchor', ['user_id'=>$legacy->id,'order_id'=>$legacyOrder->id,'--apply'=>true]), 0, 'Reconciliation repeat is idempotent');
check(Artisan::call('reset:traffic-anchor', ['user_id'=>$legacy->id,'order_id'=>$order->id,'--apply'=>true]), 1, 'Wrong account order rejected');

// Production's extra upgrade-reset event must also keep the correct schedule.
clockAt('2026-11-30 18:19:32');
admin_setting(['change_order_event_id' => 1]);
$withEvent = fixture($long);
openOrder($withEvent, $monthly, 'quarterly', Order::TYPE_UPGRADE);
check($withEvent->u + $withEvent->d, 0, 'Configured order event clears old usage');
check($withEvent->next_reset_at, ts('2026-12-30 18:19:32'), 'Configured event retains opening cycle');
check($withEvent->expired_at, ts('2027-02-28 18:19:32'), 'Configured event retains expiry');
admin_setting(['change_order_event_id' => 0]);

// Refuse uncertain historical evidence without changing any account data.
clockAt('2026-12-06 02:00:00');
$legacy->refresh()->update(['traffic_reset_anchor_at' => ts('2026-11-29 18:19:32')]);
check(Artisan::call('reset:traffic-anchor', ['user_id'=>$legacy->id,'order_id'=>$legacyOrder->id,'--apply'=>true]), 1, 'Different explicit anchor rejected');
$legacy->refresh()->update(['traffic_reset_anchor_at' => null]);
TrafficResetLog::where('user_id',$legacy->id)->delete();
check(Artisan::call('reset:traffic-anchor', ['user_id'=>$legacy->id,'order_id'=>$legacyOrder->id,'--apply'=>true]), 1, 'Missing opening evidence rejected');
foreach (['2026-11-30 18:19:32','2026-11-30 18:20:00'] as $time) {
    TrafficResetLog::create(['user_id'=>$legacy->id,'reset_type'=>'monthly','reset_time'=>$time,'trigger_source'=>'order']);
}
check(Artisan::call('reset:traffic-anchor', ['user_id'=>$legacy->id,'order_id'=>$legacyOrder->id,'--apply'=>true]), 1, 'Ambiguous opening evidence rejected');
Order::create(['user_id'=>$legacy->id,'plan_id'=>$monthly->id,'period'=>'quarterly','type'=>3,
    'status'=>3,'trade_no'=>Str::uuid()->toString(),'total_amount'=>5500,'paid_at'=>ts('2026-12-01 12:00:00')]);
check(Artisan::call('reset:traffic-anchor', ['user_id'=>$legacy->id,'order_id'=>$legacyOrder->id,'--apply'=>true]), 1, 'Later opening rejected');

// Rollback removes only the additive field; forward migration is safe on an existing database.
$preserved = $legacy->fresh()->only(['expired_at','u','d','last_reset_at','reset_count']);
$migration = require '/www/database/migrations/2026_12_06_000001_add_traffic_reset_anchor_to_users.php';
$migration->down();
check(DB::getSchemaBuilder()->hasColumn('v2_user','traffic_reset_anchor_at'), false, 'Rollback removes anchor');
$migration->up();
check($legacy->fresh()->only(['expired_at','u','d','last_reset_at','reset_count']), $preserved, 'Migration leaves entitlements and usage unchanged');
Carbon::setTestNow();
echo "PASS subscription cycles: $checks assertions; orders, persisted anchors, cron, short months, renewals, legacy reconciliation, migration rollback.\n";
}
