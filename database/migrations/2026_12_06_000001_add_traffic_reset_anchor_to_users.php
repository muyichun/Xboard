<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('v2_user', function (Blueprint $table) {
            $table->bigInteger('traffic_reset_anchor_at')->nullable()
                ->comment('Original subscription opening timestamp for monthly traffic resets');
        });
    }

    public function down(): void
    {
        Schema::table('v2_user', function (Blueprint $table) {
            $table->dropColumn('traffic_reset_anchor_at');
        });
    }
};
