<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class StatUserNode extends Model
{
    protected $table = 'v2_stat_user_node';
    public $timestamps = false;
    protected $guarded = ['id'];
    protected $casts = [
        'billing_snapshots' => 'array',
        'record_at' => 'integer',
        'first_report_at' => 'integer',
        'last_report_at' => 'integer',
        'u' => 'integer',
        'd' => 'integer',
        'billed_u' => 'integer',
        'billed_d' => 'integer',
    ];

    /** Read-only views; the original totals remain the source for legacy consumers. */
    public function billingBuckets(): array
    {
        $buckets = [];
        $legacy = clone $this;
        foreach ($this->billing_snapshots ?? [] as $snapshot) {
            $bucket = clone $this;
            $bucket->billing_factor = $snapshot['factor'];
            foreach (['u', 'd', 'billed_u', 'billed_d'] as $column) {
                $bucket->$column = $snapshot[$column];
                $legacy->$column -= $snapshot[$column];
            }
            $bucket->first_report_at = $snapshot['first_report_at'];
            $bucket->last_report_at = $snapshot['last_report_at'];
            $buckets[] = $bucket;
        }
        // Missing snapshots belong to historical reports (or compatible older workers).
        if (!$buckets || $legacy->u || $legacy->d || $legacy->billed_u || $legacy->billed_d) {
            $buckets[] = $legacy;
        }
        return $buckets;
    }
}
