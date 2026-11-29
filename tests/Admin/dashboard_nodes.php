<?php

// Additional fixtures for the dashboard/node UI regression, never a live database.
require '/www/vendor/autoload.php';
$app = require '/www/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
if (!app()->environment('testing') || !str_contains(config('database.connections.sqlite.database'), 'admin-test')) {
    throw new RuntimeException('Refusing to seed a non-test database.');
}
Illuminate\Database\Eloquent\Model::unguard();
$today = Carbon\Carbon::now('Asia/Shanghai')->startOfDay();
$cases = [
    ['up', '增长排行节点', 100, 50, true, time()],
    ['down', '下降排行节点', 50, 100, true, time() - 600],
    ['flat', '持平排行节点', 25, 25, false, time()],
    ['new', '新增排行节点', 10, 0, true, null],
];
foreach ($cases as [$key, $name, $current, $previous, $active, $lastSeen]) {
    $machine = App\Models\ServerMachine::create([
        'name' => "排行验收服务器-$key", 'token' => App\Models\ServerMachine::generateToken(),
        'is_active' => $active, 'last_seen_at' => $lastSeen,
    ]);
    $server = App\Models\Server::create([
        'name' => $name, 'type' => 'shadowsocks', 'host' => 'rank.invalid', 'port' => 443,
        'server_port' => 443, 'rate' => 1, 'group_ids' => ['1'], 'machine_id' => $machine->id,
        'protocol_settings' => ['cipher' => 'aes-128-gcm'], 'show' => 0, 'enabled' => true,
    ]);
    $user = App\Models\User::findOrFail(3)->replicate();
    $user->email = "rank-$key@admin-test.invalid";
    $user->uuid = Illuminate\Support\Str::uuid()->toString();
    $user->token = Illuminate\Support\Str::random(32);
    $user->save();
    for ($days = 0; $days < 60; $days++) {
        $amount = ($days === 0 ? $current : $previous) * 1024 * 1024;
        if (!$amount) continue;
        $stat = ['record_at' => $today->copy()->subDays($days)->timestamp,
            'record_type' => 'd', 'u' => 0, 'd' => $amount];
        App\Models\StatServer::create($stat + ['server_id' => $server->id, 'server_type' => $server->type]);
        App\Models\StatUser::create($stat + ['user_id' => $user->id, 'server_rate' => 1]);
    }
}
fwrite(STDOUT, "Dashboard/node regression fixtures ready.\n");
