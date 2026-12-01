<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('v2_stat_user_node', function (Blueprint $table) {
            // Sub-buckets preserve distinct factors even when their effective rates match.
            // Keep the original counters/index compatible with older workers and rollback.
            $table->json('billing_snapshots')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('v2_stat_user_node', function (Blueprint $table) {
            $table->dropColumn('billing_snapshots');
        });
    }
};
