<?php
require '/www/vendor/autoload.php';
$app = require '/www/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
if (!app()->environment('testing') || !str_contains(config('database.connections.sqlite.database'), 'admin-test')) throw new RuntimeException('Refusing non-test database');

use App\Http\Controllers\V2\Admin\StatController;
use App\Models\{Order, Stat, StatServer, StatUser, CommissionLog, Server};
use App\Services\StatisticalService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

function dashboardCheck(bool $ok, string $message): void { if (!$ok) throw new RuntimeException($message); }
DB::beginTransaction();
try {
    foreach ([Order::class, Stat::class, StatServer::class, StatUser::class, CommissionLog::class] as $model) $model::query()->delete();
    $today = strtotime('today'); $yesterday = strtotime('-1 day', $today); $month = strtotime(date('Y-m-01')); $last = strtotime('-1 month', $month);
    $report = static fn ($day, $paid) => Stat::create(['record_at'=>$day,'record_type'=>'d','paid_total'=>$paid,'paid_count'=>2,'commission_total'=>0,'commission_count'=>0,'order_count'=>2,'order_total'=>$paid,'register_count'=>0,'invite_count'=>0,'transfer_used_total'=>0]);
    $report($yesterday, 400); $report($last, 800); $report($today, 99999);
    $order = static fn ($name, $status, $amount, $created, $paid) => Order::create(['user_id'=>3,'plan_id'=>1,'trade_no'=>'dashboard-'.$name,'period'=>'monthly','type'=>1,'status'=>$status,'total_amount'=>$amount,'created_at'=>$created,'paid_at'=>$paid]);
    $order('cross-day',3,1000,$last+60,$today);
    $order('unpaid',0,2000,$today+60,null);
    $order('cancelled',2,3000,$today+60,$today+60);
    $controller=app(StatController::class);
    $stats=$controller->getStats()['data'];
    dashboardCheck($stats['todayIncome'] === 1000, 'Income uses payment day and ignores stale today reports');
    dashboardCheck($stats['dayIncomeGrowth'] == 150, 'Growth compares archived yesterday and live today');
    dashboardCheck($stats['lastMonthIncome'] === (800 + ($yesterday < $month ? 400 : 0)), 'Archived income survives missing order records');
    $chart=$controller->getOrder(Request::create('/', 'GET', ['start_date'=>date('Y-m-d',$today),'end_date'=>date('Y-m-d',$today)]))['data'];
    dashboardCheck($chart['summary']['paid_total'] === $stats['todayIncome'] && $chart['summary']['paid_count'] === 1, 'Today chart agrees with card without waiting for nightly reporting');
    $chart=$controller->getOrder(Request::create('/', 'GET', ['start_date'=>date('Y-m-d',$last),'end_date'=>date('Y-m-d',$last)]))['data'];
    dashboardCheck($chart['summary']['paid_total'] === 800, 'Chart retains historical reports');
    Stat::where('record_at',$yesterday)->delete();
    dashboardCheck($controller->getStats()['data']['dayIncomeGrowth'] === null, 'Zero baseline is unavailable rather than false zero growth');
    $node=Server::create(['name'=>'统计审计节点','type'=>'shadowsocks','host'=>'audit.invalid','port'=>443,'server_port'=>443,'rate'=>2,'show'=>false,'enabled'=>true]);
    foreach ([[$today,'d',10,20],[$yesterday,'d',5,7],[strtotime('tomorrow'),'d',1000,2000],[$today+1,'m',777,888]] as [$day,$type,$u,$d]) {
        StatServer::create(['server_id'=>$node->id,'server_type'=>'shadowsocks','record_type'=>$type,'record_at'=>$day,'u'=>$u,'d'=>$d]);
    }
    StatUser::create(['user_id'=>3,'server_rate'=>2,'record_type'=>'d','record_at'=>$today,'u'=>20,'d'=>40]);
    StatUser::create(['user_id'=>3,'server_rate'=>2,'record_type'=>'m','record_at'=>$today+1,'u'=>2000,'d'=>4000]);
    $stats=$controller->getStats()['data'];
    dashboardCheck($stats['todayTraffic']['total'] == 30, 'Raw traffic excludes monthly duplicate and tomorrow');
    foreach (['node'=>30,'user'=>60] as $type=>$value) {
        $rank=$controller->getTrafficRank(Request::create('/', 'GET', ['type'=>$type,'start_date'=>date('Y-m-d',$today),'end_date'=>date('Y-m-d',$today)]))['data'];
        dashboardCheck(count($rank)===1 && $rank[0]['value']==$value, 'Daily ranking uses correct raw/billed basis and exclusive end: '.$type);
    }
    $rank=$controller->getTrafficRank(Request::create('/', 'GET', ['type'=>'node','start_time'=>$yesterday,'end_time'=>$today]))['data'];
    dashboardCheck($rank[0]['value']==12, 'Timestamp API also excludes the next day');
    dashboardCheck(StatisticalService::getServerRank('today')[0]['total']===30, 'Legacy sums respect selected dates');
    $job=new App\Jobs\StatServerJob($node->toArray(), [3=>[2,3]], 'shadowsocks');
    (new ReflectionProperty($job,'receivedAt'))->setValue($job,$yesterday+86399);
    $job->handle();
    dashboardCheck(StatServer::where('server_id',$node->id)->where('record_type','d')->where('record_at',$yesterday)->sum('u')==7, 'Delayed report retains receipt day');
    dashboardCheck($controller->getStats()['data']['todayTraffic']['total']==30, 'Processing yesterday report does not inflate today');
    $old=$controller->getOverride(Request::create('/'))['data'];
    dashboardCheck($old['day_income']===$controller->getStats()['data']['todayIncome'], 'Legacy and new summary agree');
    echo "PASS dashboard audit: paid-day income, archived history, live chart, zero baseline, raw/billed units, daily-only totals, exclusive boundaries, legacy rank, delayed reports\n";
} catch (Throwable $error) { fwrite(STDERR, $error->getMessage()."\n"); exit(1); } finally { DB::rollBack(); }
