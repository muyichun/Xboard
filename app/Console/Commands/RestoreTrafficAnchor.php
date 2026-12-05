<?php

namespace App\Console\Commands;

use App\Models\Order;
use App\Models\Plan;
use App\Models\TrafficResetLog;
use App\Models\User;
use App\Services\OrderService;
use App\Services\PlanService;
use App\Services\TrafficResetService;
use Carbon\Carbon;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

class RestoreTrafficAnchor extends Command
{
    protected $signature = 'reset:traffic-anchor {user_id} {order_id} {--apply : Apply the reviewed schedule without resetting usage or changing expiry}';
    protected $description = 'Preview or restore a legacy monthly traffic anchor from a verified opening order';

    public function handle(TrafficResetService $service): int
    {
        return DB::transaction(function () use ($service) {
            $user = User::lockForUpdate()->findOrFail($this->argument('user_id'));
            $order = Order::findOrFail($this->argument('order_id'));
            if ((int) $order->user_id !== (int) $user->id
                || (int) $order->plan_id !== (int) $user->plan_id
                || (int) $order->status !== Order::STATUS_COMPLETED
                || !in_array((int) $order->type, [Order::TYPE_NEW_PURCHASE, Order::TYPE_UPGRADE], true)
                || !isset(OrderService::STR_TO_TIME[PlanService::getPeriodKey($order->period)])
                || !$order->paid_at || $user->expired_at === null) {
                $this->error('Order does not identify the current periodic subscription opening.');
                return self::FAILURE;
            }
            $method = $user->plan?->reset_traffic_method ?? (int) admin_setting('reset_traffic_method', Plan::RESET_TRAFFIC_MONTHLY);
            if (!$user->plan || $method !== Plan::RESET_TRAFFIC_MONTHLY) {
                $this->error('Only monthly anniversary schedules can be reconciled.');
                return self::FAILURE;
            }
            $laterOpening = Order::where('user_id', $user->id)->where('paid_at', '>=', $order->paid_at)
                ->where('id', '!=', $order->id)
                ->whereIn('status', [Order::STATUS_COMPLETED, Order::STATUS_DISCOUNTED])
                ->where(function ($query) {
                    $query->whereIn('type', [Order::TYPE_NEW_PURCHASE, Order::TYPE_UPGRADE])
                        ->orWhereIn('period', ['onetime', 'onetime_price']);
                })->exists();
            if ($laterOpening) {
                $this->error('A later subscription opening exists; review the order history.');
                return self::FAILURE;
            }

            // Require contemporaneous reset evidence, not an editable order updated_at.
            $paid = Carbon::createFromTimestamp($order->paid_at, config('app.timezone'));
            $times = TrafficResetLog::where('user_id', $user->id)
                ->where('trigger_source', TrafficResetLog::SOURCE_ORDER)
                ->whereBetween('reset_time', [$paid->toDateTimeString(), $paid->copy()->addMinutes(5)->toDateTimeString()])
                ->distinct()->pluck('reset_time');
            if ($times->count() !== 1) {
                $this->error('Opening time is ambiguous or lacks an order-triggered reset log.');
                return self::FAILURE;
            }
            $anchor = Carbon::parse($times->first(), config('app.timezone'))->timestamp;
            if ($user->traffic_reset_anchor_at !== null && $user->traffic_reset_anchor_at !== $anchor) {
                $this->error('An explicit, different anchor already exists; refusing to replace it.');
                return self::FAILURE;
            }
            $before = $user->only(['traffic_reset_anchor_at', 'next_reset_at']);
            $user->traffic_reset_anchor_at = $anchor;
            $next = $service->calculateNextResetTime($user)?->timestamp;
            $user->next_reset_at = $next;
            $this->line(json_encode([
                'user_id' => $user->id, 'order_id' => $order->id,
                'before' => $before,
                'after' => $user->only(['traffic_reset_anchor_at', 'next_reset_at']),
                'opening' => Carbon::createFromTimestamp($anchor, config('app.timezone'))->toDateTimeString(),
                'next_reset' => $next ? Carbon::createFromTimestamp($next, config('app.timezone'))->toDateTimeString() : null,
                'apply' => (bool) $this->option('apply'),
            ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
            if ($this->option('apply')) {
                // Save only scheduling fields. Do not fire reset hooks or alter historical counters.
                User::withoutTimestamps(fn () => $user->saveQuietly());
                Cache::forget("user_reset_status_{$user->id}");
            }
            return self::SUCCESS;
        });
    }
}
