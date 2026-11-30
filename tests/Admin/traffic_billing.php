<?php
// Exercise actual quota/stat jobs only in the disposable admin fixture.
require '/www/vendor/autoload.php';
$app = require '/www/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
if (!app()->environment('testing') || !str_contains(config('database.connections.sqlite.database'), 'admin-test')) {
    throw new RuntimeException('Refusing a non-test environment.');
}

use App\Http\Controllers\V2\Admin\StatController;
use App\Jobs\{TrafficFetchJob, StatUserJob, StatServerJob};
use App\Models\{User, Server, StatUser, StatUserNode, StatServer};
use App\Services\UserService;
use App\Services\Plugin\HookManager;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\{Bus, DB, Redis};
use Illuminate\Support\Str;

function billingCheck(bool $ok, string $message): void {
    if (!$ok) throw new RuntimeException($message);
}
function billingUser(): User {
    static $index = 0;
    return User::create([
        'email' => 'billing-' . ++$index . '@admin-test.invalid',
        'password' => password_hash(Str::random(32), PASSWORD_DEFAULT),
        'uuid' => Str::uuid()->toString(), 'token' => Str::random(32),
        'transfer_enable' => 100 * 1024 ** 3, 'expired_at' => null,
        'u' => 0, 'd' => 0, 'banned' => 0,
    ]);
}
function billingNode(float $rate, array $extra = []): Server {
    return Server::create($extra + [
        'name' => '计费隔离节点', 'type' => 'shadowsocks',
        'host' => 'billing.invalid', 'port' => 443, 'server_port' => 443,
        'rate' => $rate, 'rate_time_enable' => false,
        'show' => false, 'enabled' => true, 'u' => 0, 'd' => 0,
    ]);
}
function billingSummary(User $user): array {
    $response = app(StatController::class)->getStatUser(Request::create('/', 'GET', [
        'user_id' => $user->id, 'combined' => 1, 'pageSize' => 1,
    ]));
    foreach (['upload', 'download', 'billed'] as $key) {
        billingCheck(array_sum(array_column($response['daily_summary'], $key)) == $response['summary'][$key],
            'Daily sums must reconcile before pagination: ' . $key);
    }
    return $response;
}
function billingReport(Server $node, User $user, array $raw, array $billed, float $rate): void {
    $user->refresh();
    $beforeUser = [$user->u, $user->d];
    $beforeNode = $node->fresh();
    $legacy = StatUser::where('user_id', $user->id);
    $beforeLegacy = [(int) $legacy->sum('u'), (int) $legacy->sum('d')];
    $details = StatUserNode::where('user_id', $user->id);
    $beforeDetails = array_map(fn ($key) => (int) $details->sum($key), ['u', 'd', 'billed_u', 'billed_d']);
    (new UserService())->trafficFetch($node, $node->type, [$user->id => $raw]);
    $user->refresh();
    billingCheck([$user->u - $beforeUser[0], $user->d - $beforeUser[1]] === $billed, 'Quota must receive the billed bytes exactly once');
    billingCheck([(int) $legacy->sum('u') - $beforeLegacy[0], (int) $legacy->sum('d') - $beforeLegacy[1]] === $billed, 'Legacy daily ledger must match quota');
    $afterDetails = array_map(fn ($key) => (int) $details->sum($key), ['u', 'd', 'billed_u', 'billed_d']);
    billingCheck(array_map(fn ($i) => $afterDetails[$i] - $beforeDetails[$i], range(0, 3)) === [...$raw, ...$billed], 'Node ledger must keep raw bytes and exact billed bytes');
    billingCheck((clone $details)->where('server_rate', $rate)->exists(), 'Ledger must store the effective billing rate');
    $afterNode = $node->fresh();
    billingCheck([$afterNode->u - $beforeNode->u, $afterNode->d - $beforeNode->d] === $raw, 'Node counters must retain actual traffic');
    billingCheck((float) $afterNode->rate === (float) $beforeNode->rate, 'Stored node multiplier must not change');
    billingCheck((int) StatServer::where('server_id', $node->id)->sum('u') === $afterNode->u, 'Node statistics must agree with raw counters');
    $report = billingSummary($user);
    billingCheck($report['summary']['upload'] == $afterDetails[0] && $report['summary']['download'] == $afterDetails[1], 'Combined ledger must not duplicate raw bytes');
    billingCheck($report['summary']['billed'] == $afterDetails[2] + $afterDetails[3], 'Combined billing must not duplicate daily/detail rows');
}

$originalUsers = DB::table('v2_user')->select('id', 'u', 'd')->orderBy('id')->get()->toJson();
$originalUserIds = User::pluck('id')->all();
$pendingIds = [];
$dispatcher = Bus::getFacadeRoot();
DB::beginTransaction();
try {
    $gib = 1024 ** 3;
    foreach ([
        [1, [7, $gib], [14, 2 * $gib], 2],
        [3, [11, $gib], [66, 6 * $gib], 6],
        [0, [7, $gib], [0, 0], 0],
        [0.75, [1, 3], [1, 4], 1.5],
    ] as [$nodeRate, $raw, $billed, $effectiveRate]) {
        $user = billingUser(); $pendingIds[] = $user->id;
        $node = billingNode($nodeRate);
        billingReport($node, $user, $raw, $billed, $effectiveRate);
        // Reuse the model to catch accidental 2x -> 4x compounding.
        billingReport($node, $user, $raw, $billed, $effectiveRate);
    }

    $user = billingUser(); $pendingIds[] = $user->id;
    $node = billingNode(3, ['rate_time_enable' => true, 'rate_time_ranges' => [['start' => '00:00', 'end' => '23:59', 'rate' => 0.5]]]);
    billingReport($node, $user, [101, 203], [101, 203], 1);
    $node->rate_time_ranges = [];
    $node->rate = 3;
    billingReport($node, $user, [101, 203], [606, 1218], 6);

    // Both plugin hooks still run before the once-only global factor.
    $seen = [];
    HookManager::registerFilter('traffic.process.before', function ($value) use (&$seen) {
        $seen[] = (float) $value[0]['rate']; $value[0]['rate'] = 3; return $value;
    });
    HookManager::registerFilter('traffic.before_process', function ($value) use (&$seen) {
        $seen[] = (float) $value[0]['rate']; $value[0]['rate'] = 0.75; return $value;
    });
    $user = billingUser(); $pendingIds[] = $user->id;
    billingReport(billingNode(1), $user, [3, 5], [4, 7], 1.5);
    billingCheck($seen === [1.0, 3.0], 'Plugin hooks must receive unscaled rates in their existing order');
    HookManager::remove('traffic.process.before');
    HookManager::remove('traffic.before_process');

    // Old serialized reports retain their original rate even when consumed after rollout.
    $user = billingUser(); $pendingIds[] = $user->id;
    $user->update(['u' => 123, 'd' => 456]);
    $node = billingNode(1);
    $snapshot = $node->toArray();
    foreach ([new TrafficFetchJob($snapshot, [$user->id => [31, 17]], $node->type, time()),
              new StatUserJob($snapshot, [$user->id => [31, 17]], $node->type),
              new StatServerJob($snapshot, [$user->id => [31, 17]], $node->type)] as $job) {
        unserialize(serialize($job))->handle();
    }
    billingCheck([$user->fresh()->u, $user->fresh()->d] === [154, 473], 'Old queued traffic and historical quota must not be doubled');
    billingReport($node, $user, [31, 17], [62, 34], 2);
    billingCheck([$user->fresh()->u, $user->fresh()->d] === [216, 507], 'Only new traffic gets the new billing factor');
    $report = billingSummary($user);
    billingCheck($report['total'] === 2 && $report['summary']['billed'] === 144, 'Old/new same-day billing buckets must remain distinct and count once');

    // New jobs serialize the shared rate snapshot; later node edits cannot alter it.
    $user = billingUser(); $pendingIds[] = $user->id;
    $node = billingNode(1);
    Bus::fake([TrafficFetchJob::class, StatUserJob::class, StatServerJob::class]);
    (new UserService())->trafficFetch($node, $node->type, [$user->id => [13, 29]]);
    $jobs = [];
    foreach ([TrafficFetchJob::class, StatUserJob::class, StatServerJob::class] as $class) {
        $captured = Bus::dispatched($class);
        billingCheck($captured->count() === 1, 'Exactly one job per destination');
        $jobs[] = serialize($captured->first());
    }
    Bus::swap($dispatcher);
    $node->update(['rate' => 3]);
    foreach ($jobs as $payload) unserialize($payload)->handle();
    billingCheck([$user->fresh()->u, $user->fresh()->d] === [26, 58], 'Queued reports must retain the receipt-time multiplier');
    billingCheck(StatUserNode::where('user_id', $user->id)->value('server_rate') == 2, 'Quota and ledger must use the same serialized multiplier');

    $user = billingUser(); $pendingIds[] = $user->id;
    $user->update(['transfer_enable' => 2 * $gib]);
    billingCheck((new UserService())->getAvailableUsers()->contains('id', $user->id), 'Fixture user starts available');
    billingReport(billingNode(1), $user, [0, $gib], [0, 2 * $gib], 2);
    billingCheck(!(new UserService())->getAvailableUsers()->contains('id', $user->id), '2x billing must actually exhaust quota, not just change display');
    billingCheck(DB::table('v2_user')->whereIn('id', $originalUserIds)->select('id', 'u', 'd')->orderBy('id')->get()->toJson() === $originalUsers, 'Existing user balances must remain unchanged');
    fwrite(STDOUT, "PASS 2x billing: quota, daily/detail ledgers, raw traffic, zero/fractional/scheduled rates, hooks, old/new queue snapshots and exhaustion\n");
} finally {
    Bus::swap($dispatcher);
    HookManager::remove('traffic.process.before');
    HookManager::remove('traffic.before_process');
    DB::rollBack();
    if ($pendingIds) Redis::srem('traffic:pending_check', ...$pendingIds);
}
