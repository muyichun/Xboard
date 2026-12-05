<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration {
    public function up(): void
    {
        foreach (DB::table('v2_notice')->where('content', 'like', '%📢%')->get(['id', 'content']) as $notice) {
            DB::table('v2_notice')->where('id', $notice->id)->update([
                'content' => str_replace('📢', '📣', $notice->content),
            ]);
        }
    }

    public function down(): void
    {
        // Existing 📣 cannot be distinguished from replacements; keep editorial content.
    }
};
