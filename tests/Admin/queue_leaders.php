<?php
require '/www/vendor/autoload.php';
$app = require '/www/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
if (!app()->environment('testing') || !str_contains(config('database.connections.sqlite.database'), 'admin-test')) {
    throw new RuntimeException('Refusing a non-test environment.');
}

use App\Http\Controllers\V2\Admin\SystemController;
use Laravel\Horizon\Contracts\MetricsRepository;

function queueCheck(bool $ok, string $message): void {
    if (!$ok) throw new RuntimeException($message);
}
$metrics = app(MetricsRepository::class);
queueCheck(count($metrics->measuredQueues()) === 0, 'Requires isolated queue metrics');
$redis = $metrics->connection();
$names = ['stat', 'traffic_fetch', 'send_email'];
$stats = fn () => app(SystemController::class)->getQueueStats()->getData(true)['data'];
$sample = static function (string $queue, int $time, $count, $runtime) use ($redis): void {
    $redis->zadd('snapshot:queue:' . $queue, $time, json_encode([
        'time' => $time, 'throughput' => $count, 'runtime' => $runtime, 'wait' => 0,
    ]));
};
try {
    $empty = $stats();
    queueCheck($empty['queueWithMaxRuntime'] === null && $empty['queueWithMaxThroughput'] === null, 'No metrics means no leader');
    foreach ($names as $name) $metrics->incrementQueue($name, 1);
    $empty = $stats();
    queueCheck($empty['queueWithMaxRuntime'] === null && $empty['queueWithMaxThroughput'] === null, 'No snapshots must not pick the last queue');
    // Reproduce the 24 retained production snapshots, with misleading older leaders.
    for ($time = 1; $time <= 24; $time++) {
        $sample('stat', $time, $time === 24 ? '145' : '1', $time === 24 ? '8.47' : '1');
        $sample('traffic_fetch', $time, $time === 24 ? '73' : '999', $time === 24 ? '5.94' : '999');
        $sample('send_email', $time, false, false);
    }
    $result = $stats();
    queueCheck($result['queueWithMaxThroughput'] === 'stat', 'Throughput uses latest numeric values across 24 snapshots');
    queueCheck($result['queueWithMaxRuntime'] === 'stat', 'Runtime uses latest average, not historical maximum');
    $sample('send_email', 25, '2', '100.5');
    $result = $stats();
    queueCheck($result['queueWithMaxThroughput'] === 'stat' && $result['queueWithMaxRuntime'] === 'send_email', 'Leaders can be different queues');
    $sample('traffic_fetch', 25, '200', '4');
    queueCheck($stats()['queueWithMaxThroughput'] === 'traffic_fetch', 'Leader follows new snapshots');
    foreach ($names as $name) $sample($name, 26, false, false);
    $empty = $stats();
    queueCheck($empty['queueWithMaxRuntime'] === null && $empty['queueWithMaxThroughput'] === null, 'Idle interval must not reuse older leaders');
    echo "PASS queue leaders: empty/missing/idle snapshots, 24-snapshot regression, numeric values, independent and changing leaders\n";
} finally {
    foreach ($names as $name) {
        $redis->del('snapshot:queue:' . $name, 'queue:' . $name);
    }
    $redis->del('measured_queues');
}
