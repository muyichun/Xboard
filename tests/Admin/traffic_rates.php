<?php
require '/www/vendor/autoload.php';
$app = require '/www/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
if (!app()->environment('testing') || !str_contains(config('database.connections.sqlite.database'), 'admin-test')) {
    throw new RuntimeException('Refusing a non-test environment.');
}

use App\Models\StatUser;
use App\Models\StatUserNode;
use App\Http\Controllers\V2\Admin\StatController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

function rateCheck(bool $ok, string $message): void {
    if (!$ok) throw new RuntimeException($message);
}
function rateReport(): array {
    return app(StatController::class)->getStatUser(Request::create('/', 'GET', ['user_id' => 3, 'combined' => 1, 'pageSize' => 500]));
}
$original = admin_setting('traffic_billing_factor_started_at', 0);
DB::beginTransaction();
try {
    $at = strtotime('2026-11-26 13:00:00');
    admin_setting(['traffic_billing_factor_started_at' => $at]);
    $seed = StatUserNode::where('server_id', 9002)->first();
    $mixed = $seed->replicate();
    $mixed->server_id = 9920;
    $mixed->server_rate = 2;
    $mixed->first_report_at = $at - 60;
    $mixed->last_report_at = $at + 60;
    $mixed->save();
    $boundary = $mixed->replicate();
    $boundary->server_id = 9921;
    $boundary->first_report_at = $at;
    $boundary->save();
    StatUser::create(['user_id' => 3, 'server_rate' => 5, 'record_at' => strtotime('2026-11-26'), 'record_type' => 'd', 'u' => 50, 'd' => 100]);
    StatUser::create(['user_id' => 3, 'server_rate' => 6, 'record_at' => strtotime('2026-11-28'), 'record_type' => 'd', 'u' => 600, 'd' => 1200]);
    $report = rateReport();
    $rows = collect($report['data']);
    $before = $rows->first(fn ($r) => $r['server_id'] === 9002);
    rateCheck($before['base_rate'] == 1.5 && $before['billing_factor'] === 1, 'Before activation retains original base x 1');
    $after = $rows->first(fn ($r) => $r['server_id'] === 9001 && $r['server_rate'] == 3);
    rateCheck($after['base_rate'] == 1.5 && $after['billing_factor'] === 2, 'After activation splits frozen effective rate by 2');
    $zero = $rows->first(fn ($r) => $r['server_rate'] == 0);
    rateCheck($zero['base_rate'] == 0 && $zero['billing_factor'] === 2, 'Zero rate still identifies the extra factor');
    $crossing = $rows->first(fn ($r) => $r['server_id'] === 9920);
    rateCheck($crossing['base_rate'] === null && $crossing['billing_factor'] === null, 'Do not invent decomposition for a mixed interval');
    $boundaryRow = $rows->first(fn ($r) => $r['server_id'] === 9921);
    rateCheck($boundaryRow['billing_factor'] === null, 'Whole-second records at activation must remain unclassified');
    $legacySameDay = $rows->first(fn ($r) => $r['source'] === 'legacy' && $r['server_rate'] == 5);
    rateCheck($legacySameDay['billing_factor'] === null, 'A legacy day crossing activation has no minute-level proof');
    $legacyNextDay = $rows->first(fn ($r) => $r['source'] === 'legacy' && $r['server_rate'] == 6);
    rateCheck($legacyNextDay['base_rate'] == 3 && $legacyNextDay['billing_factor'] === 2, 'Legacy days entirely after activation can be split');
    // The merged protocol interval must also preserve uncertainty across the boundary.
    $newProtocol = $seed->replicate();
    $newProtocol->server_type = 'tuic';
    $newProtocol->first_report_at = $at + 5;
    $newProtocol->last_report_at = $at + 30;
    $newProtocol->save();
    $merged = collect(rateReport()['data'])->first(fn ($r) => $r['server_id'] === 9002);
    rateCheck($merged['billing_factor'] === null, 'Protocol merge must consider the full receipt interval');
    $totals = rateReport()['summary'];
    admin_setting(['traffic_billing_factor_started_at' => 0]);
    $unknown = rateReport();
    rateCheck(collect($unknown['data'])->every(fn ($r) => $r['base_rate'] === null && $r['billing_factor'] === null), 'Missing activation metadata must not guess');
    rateCheck($unknown['summary'] === $totals, 'Display metadata must not alter raw or billed totals');
    fwrite(STDOUT, "PASS billing factor decomposition: old/new, zero, legacy days, mixed intervals, merged protocols, missing metadata and unchanged totals\n");
} finally {
    DB::rollBack();
    admin_setting(['traffic_billing_factor_started_at' => $original]);
}
