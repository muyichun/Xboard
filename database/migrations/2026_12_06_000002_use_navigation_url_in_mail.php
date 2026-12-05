<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

return new class extends Migration {
    public function up(): void
    {
        if (!DB::table('v2_settings')->where('name', 'nav_url')->exists()) {
            // Container migrations run before Redis starts; avoid Setting::save's Redis store.
            DB::table('v2_settings')->insert([
                'name' => 'nav_url', 'value' => 'https://go.myjxcloud.com',
                'created_at' => now(), 'updated_at' => now(),
            ]);
            Cache::forget('admin_settings');
        }

        // Preserve custom HTML, subjects, and every other variable.
        foreach (DB::table('v2_mail_templates')->get() as $template) {
            $replace = fn ($text) => preg_replace('/(\{\{\s*)url(?=\s*(?:\||\}\}))/', '${1}nav_url', $text);
            DB::table('v2_mail_templates')->where('id', $template->id)->update([
                'subject' => $replace($template->subject),
                'content' => $replace($template->content),
            ]);
            Cache::forget("mail_template:{$template->name}");
        }
    }

    public function down(): void
    {
        // Content edits are not reversed blindly: restore the pre-release DB backup if needed.
    }
};
