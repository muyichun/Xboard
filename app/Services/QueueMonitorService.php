<?php

namespace App\Services;

use Illuminate\Support\Facades\Queue;
use Laravel\Horizon\Contracts\MetricsRepository;

class QueueMonitorService
{
    public function snapshot(MetricsRepository $metrics, array $supervisors, array $masters): array
    {
        $names = [];
        $processes = $activeProcesses = $pausedProcesses = 0;
        $add = static function (string $connection, string $queues) use (&$names): void {
            foreach (explode(',', $queues) as $queue) {
                if ($queue !== '') $names[$connection . ':' . $queue] = [$connection, $queue];
            }
        };
        foreach ($supervisors as $supervisor) {
            foreach ($supervisor->processes as $key => $count) {
                [$connection, $queues] = explode(':', $key, 2);
                $add($connection, $queues);
                $processes += $count;
                if (($supervisor->status ?? null) === 'running') $activeProcesses += $count;
                else $pausedProcesses += $count;
            }
        }
        // Include configured queues even when all their workers have stopped.
        $configuration = config('horizon.environments.' . app()->environment(), [])
            + config('horizon.environments.*', []);
        foreach ($configuration as $options) {
            $queues = $options['queue'] ?? [];
            $add($options['connection'] ?? 'redis', is_array($queues) ? implode(',', $queues) : $queues);
        }
        foreach ($metrics->measuredQueues() as $queue) $add('redis', $queue);
        $runningMasters = collect($masters)->where('status', 'running')->count();
        if (!$runningMasters) {
            $activeProcesses = 0;
            $pausedProcesses = $processes;
        }
        $state = !$masters ? 'stopped' : (!$runningMasters ? 'paused'
            : (!$activeProcesses ? 'no_workers' : ($pausedProcesses ? 'partial' : 'running')));
        $rows = [];
        foreach ($names as [$connection, $queue]) {
            $driver = Queue::connection($connection);
            $pending = $driver->pendingSize($queue);
            $createdAt = $pending ? $driver->creationTimeOfOldestPendingJob($queue) : null;
            $rows[] = [
                'name' => $queue,
                'connection' => $connection,
                'pending' => $pending,
                'reserved' => $driver->reservedSize($queue),
                'delayed' => $driver->delayedSize($queue),
                // Includes retry age; it is not a prediction of time to completion.
                'oldest_pending_age' => $createdAt === null ? null : max(0, time() - (int) $createdAt),
            ];
        }
        $pending = array_sum(array_column($rows, 'pending'));
        $ages = array_column(array_filter($rows, fn ($row) => $row['pending'] > 0), 'oldest_pending_age');
        return [
            'state' => $state,
            'processes' => $processes,
            'activeProcesses' => $activeProcesses,
            'pausedProcesses' => $pausedProcesses,
            'pendingJobs' => $pending,
            'reservedJobs' => array_sum(array_column($rows, 'reserved')),
            'delayedJobs' => array_sum(array_column($rows, 'delayed')),
            'oldestPendingAge' => !$pending ? 0 : (in_array(null, $ages, true) ? null : max($ages)),
            'workload' => $rows,
        ];
    }
}
