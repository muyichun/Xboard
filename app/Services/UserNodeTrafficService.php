<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

class UserNodeTrafficService
{
    /** Keep raw bytes and per-report billed bytes, including zero-rate nodes. */
    public function record(int $userId, array $server, string $protocol, array $traffic, int $receivedAt): void
    {
        $u = (int) $traffic[0];
        $d = (int) $traffic[1];
        if ($u === 0 && $d === 0) {
            return;
        }

        $table = 'v2_stat_user_node';
        $connection = DB::connection();
        $grammar = $connection->getQueryGrammar();
        $mysql = in_array($connection->getDriverName(), ['mysql', 'mariadb'], true);
        $current = fn (string $column) => $grammar->wrap($table . '.' . $column);
        $incoming = fn (string $column) => $mysql
            ? 'VALUES(' . $grammar->wrap($column) . ')'
            : $grammar->wrap('excluded.' . $column);
        $updates = [];
        foreach (['u', 'd', 'billed_u', 'billed_d'] as $column) {
            $updates[$column] = DB::raw($current($column) . ' + ' . $incoming($column));
        }
        foreach (['first_report_at' => '<', 'last_report_at' => '>'] as $column => $operator) {
            $updates[$column] = DB::raw('CASE WHEN ' . $incoming($column) . " $operator " . $current($column)
                . ' THEN ' . $incoming($column) . ' ELSE ' . $current($column) . ' END');
        }
        $key = [
            'user_id' => $userId,
            'server_id' => $server['id'],
            'server_type' => $protocol,
            'server_rate' => $server['rate'],
            'record_at' => strtotime(date('Y-m-d', $receivedAt)),
        ];
        $values = [
            'u' => $u,
            'd' => $d,
            'billed_u' => intval($u * $server['rate']),
            'billed_d' => intval($d * $server['rate']),
            'first_report_at' => $receivedAt,
            'last_report_at' => $receivedAt,
        ];
        DB::transaction(function () use ($table, $key, $values, $updates, $server) {
            // The upsert locks this bucket before the snapshot read/merge, including SQLite.
            DB::table($table)->upsert([$key + ['server_name' => $server['name']] + $values],
                ['user_id', 'record_at', 'server_id', 'server_type', 'server_rate'], $updates);
            $factor = $server['billing_factor'] ?? null;
            if ($factor === null) return; // Old queued reports keep their original billing.

            $query = DB::table($table)->where($key);
            $record = (clone $query)->lockForUpdate()->first();
            $snapshots = json_decode($record->billing_snapshots ?? '{}', true, 512, JSON_THROW_ON_ERROR);
            $factorKey = number_format((float) $factor, 2, '.', '');
            $snapshot = $snapshots[$factorKey] ?? [
                'factor' => (float) $factor, 'u' => 0, 'd' => 0, 'billed_u' => 0, 'billed_d' => 0,
                'first_report_at' => $values['first_report_at'], 'last_report_at' => $values['last_report_at'],
            ];
            foreach (['u', 'd', 'billed_u', 'billed_d'] as $column) {
                $snapshot[$column] += $values[$column];
            }
            $snapshot['first_report_at'] = min($snapshot['first_report_at'], $values['first_report_at']);
            $snapshot['last_report_at'] = max($snapshot['last_report_at'], $values['last_report_at']);
            $snapshots[$factorKey] = $snapshot;
            $query->update(['billing_snapshots' => json_encode($snapshots, JSON_THROW_ON_ERROR)]);
        }, 3);
    }
}
