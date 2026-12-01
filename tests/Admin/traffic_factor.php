<?php
require '/www/vendor/autoload.php';
$app = require '/www/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
if (!app()->environment('testing') || !str_contains(config('database.connections.sqlite.database'), 'admin-test')) {
    throw new RuntimeException('Refusing a non-test environment.');
}

use App\Http\Controllers\V2\Admin\StatController;
use App\Http\Requests\Admin\ConfigSave;
use App\Jobs\{TrafficFetchJob, StatUserJob, StatServerJob};
use App\Models\{User, Server, StatUser, StatUserNode};
use App\Services\UserService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\{Bus, DB, Redis, Validator};
use Illuminate\Support\Str;

function factorCheck(bool $ok, string $message): void {
    if (!$ok) throw new RuntimeException($message);
}
function factorLedger(User $user): array {
    return app(StatController::class)->getStatUser(Request::create('/', 'GET', [
        'user_id' => $user->id, 'combined' => 1, 'pageSize' => 500,
    ]));
}
foreach ([null, '', 0, -1, 100.01, 'nan', '1.234', []] as $invalid) {
    factorCheck(Validator::make(['traffic_billing_factor' => $invalid], ConfigSave::RULES)->fails(), 'Reject invalid factor');
}
foreach ([0.01, 0.5, 1, '1.25', 2, 100] as $valid) {
    factorCheck(Validator::make(['traffic_billing_factor' => $valid], ConfigSave::RULES)->passes(), 'Accept valid factor');
}
factorCheck(Validator::make(['app_name' => 'Other settings'], ConfigSave::RULES)->passes(), 'Legacy partial saves do not require a factor');
$originalFactor = admin_setting('traffic_billing_factor', 2);
$originalUsers = User::orderBy('id')->get(['id', 'u', 'd', 'transfer_enable'])->toJson();
$originalIds = User::pluck('id')->all();
$dispatcher = Bus::getFacadeRoot();
DB::beginTransaction();
try {
    $user = User::create([
        'email' => 'factor@admin-test.invalid', 'password' => password_hash(Str::random(32), PASSWORD_DEFAULT),
        'uuid' => Str::uuid()->toString(), 'token' => Str::random(32), 'transfer_enable' => 100 * 1024 ** 3,
        'expired_at' => null, 'u' => 0, 'd' => 0, 'banned' => 0,
    ]);
    $node = Server::create([
        'name' => '倍率验收节点', 'type' => 'shadowsocks', 'host' => 'billing.invalid',
        'port' => 443, 'server_port' => 443, 'rate' => 3, 'rate_time_enable' => false,
        'show' => false, 'enabled' => true, 'u' => 0, 'd' => 0,
    ]);
    $send = fn (array $raw) => (new UserService())->trafficFetch($node, $node->type, [$user->id => $raw]);
    admin_setting(['traffic_billing_factor' => 2]);
    $send([5, 11]); // 3 x 2, effective 6
    factorCheck([$user->fresh()->u, $user->fresh()->d] === [30, 66], 'Default billing remains twice the node rate');
    $history = StatUserNode::where('user_id', $user->id)->first()->billing_snapshots;

    Bus::fake([TrafficFetchJob::class, StatUserJob::class, StatServerJob::class]);
    $send([5, 11]);
    $jobs = [];
    foreach ([TrafficFetchJob::class, StatUserJob::class, StatServerJob::class] as $class) {
        $jobs[] = serialize(Bus::dispatched($class)->sole());
    }
    Bus::swap($dispatcher);
    admin_setting(['traffic_billing_factor' => 3]);
    factorCheck(StatUserNode::where('user_id', $user->id)->first()->billing_snapshots === $history, 'Configuration changes cannot rewrite snapshots');
    foreach ($jobs as $payload) unserialize($payload)->handle();
    factorCheck([$user->fresh()->u, $user->fresh()->d] === [60, 132], 'Already queued reports keep the factor 2 snapshot');

    $node->rate = 2;
    $send([5, 11]); // 2 x 3, also effective 6
    $rows = collect(factorLedger($user)['data']);
    factorCheck($rows->count() === 2, 'Identical effective rates with different factors stay distinct');
    factorCheck($rows->firstWhere('billing_factor', 2)['base_rate'] == 3, 'Original 3 x 2 decomposition retained');
    factorCheck($rows->firstWhere('billing_factor', 3)['base_rate'] == 2, 'New 2 x 3 decomposition retained');
    factorCheck($rows->firstWhere('billing_factor', 2)['billed_u'] === 60, 'Repeated snapshots accumulate without replacement');

    // Older code/serialized payloads can still update the unchanged original bucket and index.
    $old = $node->toArray(); $old['rate'] = 6;
    (new TrafficFetchJob($old, [$user->id => [2, 3]], $node->type, time()))->handle();
    (new StatUserJob($old, [$user->id => [2, 3]], $node->type))->handle();
    factorCheck(factorLedger($user)['total'] === 2, 'Proven historical factor merges with matching snapshots without duplicates');
    factorCheck(collect(factorLedger($user)['data'])->firstWhere('billing_factor', 2)['billed_u'] === 72, 'Historical bytes remain counted exactly once');

    admin_setting(['traffic_billing_factor' => 0.5]);
    $node->rate = 3;
    $send([7, 9]); // each direction truncates separately: 10 + 13
    factorCheck([$user->fresh()->u, $user->fresh()->d] === [112, 229], 'New fractional factor matches quota byte rounding');
    $node->rate = 0;
    $send([1, 2]);
    admin_setting(['traffic_billing_factor' => 1]);
    $send([3, 4]);
    $report = factorLedger($user);
    $free = array_values(array_filter($report['data'], fn ($r) => $r['server_rate'] == 0));
    factorCheck(count($free) === 2 && array_sum(array_column($free, 'billed_u')) === 0, 'Free nodes keep raw traffic and each factor');
    factorCheck($report['summary']['billed'] === 341, 'Combined billed total matches quota exactly');
    factorCheck($report['summary']['upload'] === 28 && $report['summary']['download'] === 51, 'Raw usage is neither scaled nor duplicated');
    factorCheck(array_sum(array_column($report['daily_summary'], 'billed')) === 341, 'Daily totals reconcile');
    factorCheck((int) StatUser::where('user_id', $user->id)->sum(DB::raw('u + d')) === 341, 'Legacy totals reconcile');

    // A snapshot merge failure must roll back both daily and node increments.
    $node->rate = 6;
    $record = StatUserNode::where('user_id', $user->id)->where('server_rate', 6)->first();
    $before = [$record->u, $record->d, StatUser::where('user_id', $user->id)->sum('u')];
    DB::table('v2_stat_user_node')->where('id', $record->id)->update(['billing_snapshots' => '{invalid']);
    $snapshot = $node->toArray(); $snapshot['billing_factor'] = 1;
    try {
        (new StatUserJob($snapshot, [$user->id => [100, 200]], $node->type))->handle();
        throw new RuntimeException('Expected JSON failure');
    } catch (JsonException) {}
    $record->refresh();
    factorCheck([$record->u, $record->d, StatUser::where('user_id', $user->id)->sum('u')] === $before, 'Snapshot failure must be atomic with both ledgers');
    factorCheck(User::whereIn('id', $originalIds)->orderBy('id')->get(['id', 'u', 'd', 'transfer_enable'])->toJson() === $originalUsers, 'Existing users are unchanged');
    fwrite(STDOUT, "PASS configurable factor: validation, same-rate decomposition, fractional/free billing, old/new queue snapshots, history, daily totals and atomic rollback\n");
} finally {
    Bus::swap($dispatcher);
    DB::rollBack();
    admin_setting(['traffic_billing_factor' => $originalFactor]);
    if (isset($user)) Redis::srem('traffic:pending_check', $user->id);
}
