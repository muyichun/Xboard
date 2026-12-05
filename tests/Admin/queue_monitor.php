<?php
require '/www/vendor/autoload.php'; $app=require '/www/bootstrap/app.php'; $app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
if (!app()->environment('testing') || !str_contains(config('database.connections.sqlite.database'),'admin-test')) throw new RuntimeException('Refusing non-test environment');
use Illuminate\Support\Facades\Queue;
use App\Services\QueueMonitorService;
use Laravel\Horizon\Contracts\MetricsRepository;
function monitorCheck(bool $ok,string $message):void {if(!$ok) throw new RuntimeException($message);}
$previous=config('horizon.environments.testing');
config(['horizon.environments.testing'=>['test'=>['connection'=>'redis','queue'=>['audit_pending','audit_work']]]]);
$redis=Queue::connection('redis')->getConnection();
$service=app(QueueMonitorService::class); $metrics=app(MetricsRepository::class);
try {
    $redis->rpush('queues:audit_pending',json_encode(['createdAt'=>time()-120]),json_encode(['createdAt'=>time()]));
    $redis->zadd('queues:audit_work:reserved',time()+60,'reserved-test');
    $redis->zadd('queues:audit_work:delayed',time()+600,'delayed-test');
    $sup=[(object)['status'=>'running','processes'=>['redis:audit_pending'=>3]],(object)['status'=>'paused','processes'=>['redis:audit_work'=>2]]];
    $masters=[(object)['status'=>'running']];
    $s=$service->snapshot($metrics,$sup,$masters);
    monitorCheck($s['pendingJobs']===2 && $s['reservedJobs']===1 && $s['delayedJobs']===1,'Separate queued/reserved/delayed counts');
    monitorCheck($s['activeProcesses']===3 && $s['pausedProcesses']===2 && $s['processes']===5,'Count workers, not masters');
    monitorCheck($s['state']==='partial' && $s['oldestPendingAge']>=120,'Partial pause and actual task age');
    $s=$service->snapshot($metrics,[],[]);
    monitorCheck($s['state']==='stopped' && $s['pendingJobs']===2,'Stopped workers must not hide configured queue backlog');
    $s=$service->snapshot($metrics,$sup,[(object)['status'=>'paused']]);
    monitorCheck($s['state']==='paused' && $s['activeProcesses']===0,'Paused master has no active workers');
    monitorCheck($service->snapshot($metrics,[],$masters)['state']==='no_workers','Running master alone is insufficient');
    $redis->del('queues:audit_pending'); $redis->rpush('queues:audit_pending','{}');
    monitorCheck($service->snapshot($metrics,[],$masters)['oldestPendingAge']===null,'Missing timestamp is unknown, not zero');
    echo "PASS queue monitoring: ready/reserved/delayed, worker counts, stopped and paused states, actual age, unknown timestamps\n";
} catch (Throwable $error) { fwrite(STDERR, $error->getMessage()."\n"); exit(1); } finally {
    foreach(['queues:audit_pending','queues:audit_work:reserved','queues:audit_work:delayed'] as $key) $redis->del($key);
    config(['horizon.environments.testing'=>$previous]);
}
