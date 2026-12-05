<?php
require '/www/vendor/autoload.php';
$app = require '/www/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
if (!app()->environment('testing') || !str_contains(config('database.connections.sqlite.database'), 'admin-test-nav')) {
    throw new RuntimeException('Refusing a non-isolated database.');
}

use App\Models\MailTemplate;
use App\Models\Notice;
use App\Services\MailService;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Validator;

$checks = 0;
set_exception_handler(function (Throwable $e) { fwrite(STDERR, $e->getMessage() . PHP_EOL); exit(1); });
function check(bool $ok, string $label): void {
    global $checks;
    if (!$ok) throw new RuntimeException($label);
    $checks++;
}

check(admin_setting('nav_url') === 'https://go.myjxcloud.com', 'Default navigation setting');
admin_setting(['app_url' => 'https://panel.example.invalid', 'email_host' => '', 'nav_url' => 'https://nav.example.invalid/?a=1&b=2']);
$template = MailTemplate::create(['name' => 'verify', 'subject' => '{{url}} {{name}}',
    'content' => '<a href="{{ url }}">{{url|fallback}}</a><b>{{code}}</b>{{app.url}} {{link}}']);
Cache::put('mail_template:verify', $template, 3600);
$notice = Notice::create(['title' => 'Do not change 📢 title', 'content' => "📢 First\n📣 Existing\n📢 Second", 'show' => true]);
$mailMigration = require '/www/database/migrations/2026_12_06_000002_use_navigation_url_in_mail.php';
$noticeMigration = require '/www/database/migrations/2026_12_06_000003_use_red_notice_megaphone.php';
$mailMigration->up();
$noticeMigration->up();
check($template->fresh()->content === '<a href="{{ nav_url }}">{{nav_url|fallback}}</a><b>{{code}}</b>{{app.url}} {{link}}', 'Exact custom-template conversion');
check($template->fresh()->subject === '{{nav_url}} {{name}}', 'Subject conversion');
check(Cache::get('mail_template:verify') === null, 'Stale template cache cleared');
check(admin_setting('nav_url') === 'https://nav.example.invalid/?a=1&b=2', 'Existing navigation preserved');
check($notice->fresh()->content === "📣 First\n📣 Existing\n📣 Second", 'Notice emoji conversion');
check($notice->fresh()->title === 'Do not change 📢 title', 'Notice metadata preserved');
$before = $template->fresh()->toArray();
$mailMigration->up(); $noticeMigration->up();
check($template->fresh()->toArray() === $before, 'Migration is idempotent');

$rules = ['nav_url' => App\Http\Requests\Admin\ConfigSave::RULES['nav_url']];
foreach (['https://go.myjxcloud.com', 'http://nav.example.invalid/path'] as $url) {
    check(Validator::make(['nav_url' => $url], $rules)->passes(), 'Valid navigation URL');
}
foreach (['', null, 'javascript:alert(1)', 'ftp://nav.example.invalid', 'go.myjxcloud.com'] as $url) {
    check(Validator::make(['nav_url' => $url], $rules)->fails(), 'Invalid navigation URL rejected');
}
check(Validator::make([], $rules)->passes(), 'Unrelated config saves work');

config(['mail.driver' => 'array', 'mail.default' => 'array', 'mail.mailers.array' => ['transport' => 'array'], 'mail.from.address' => 'sender@example.invalid']);
Mail::purge();
$params = ['email' => 'recipient@example.invalid', 'subject' => 'Test', 'template_name' => 'verify',
    'template_value' => ['name' => 'Test', 'code' => '123456', 'url' => 'https://old.example.invalid', 'link' => 'https://panel.example.invalid/login?token=test', 'content' => 'Visit {{nav_url}}', 'content_mode' => 'text']];
$result = MailService::sendEmail($params);
check($result['error'] === null, 'Customized template sends: ' . ($result['error'] ?? ''));
$transport = Mail::mailer()->getSymfonyTransport();
$html = $transport->messages()->last()->getOriginalMessage()->getHtmlBody();
check(str_contains($html, 'https://nav.example.invalid/?a=1&amp;b=2'), 'Navigation URL HTML escaped');
check(str_contains($html, 'https://panel.example.invalid/login?token=test'), 'Dedicated login URL preserved');
check(!str_contains($html, 'https://old.example.invalid'), 'Queued legacy URL not reused');

MailTemplate::query()->delete();
foreach (array_keys(MailTemplate::TEMPLATES) as $name) {
    Cache::forget('mail_template:' . $name);
    $params['template_name'] = $name;
    $result = MailService::sendEmail($params);
    check($result['error'] === null, "Built-in $name sends");
    $html = $transport->messages()->last()->getOriginalMessage()->getHtmlBody();
    check(str_contains($html, 'https://nav.example.invalid/?a=1&amp;b=2'), "Built-in $name navigation rendered");
    check(!str_contains($html, '{{nav_url}}'), "Built-in $name has no unresolved navigation placeholder");
    if ($name === 'mailLogin') check(str_contains($html, 'https://panel.example.invalid/login?token=test'), 'Built-in login link preserved');
}
echo "PASS: $checks navigation, mail rendering, migration and notice assertions\n";
