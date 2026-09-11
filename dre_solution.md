А, тогда ситуация становится гораздо понятнее. Для Playwright я бы подозревал не сам URL, а антибот/защиту сайта либо особенности headless-браузера.

Я дополнительно проверил сайт: обычный веб-доступ получает содержимое страницы, но на страницах Diário da República также встречается JavaScript is required.

Что особенно интересно

Cloudflare прямо указывает, что его JavaScript Detection использует выполнение JS в браузере и выдаёт cf_clearance cookie после проверки. При этом Cloudflare отдельно предупреждает, что автоматизированные браузеры, включая Playwright, не считаются поддерживаемой средой для прохождения production challenges.

Поэтому возможна такая картина:

Обычный Chrome
     │
     ▼
diariodarepublica.pt
     │
     ├── JS выполняется
     ├── browser signals выглядят нормально
     └── страница загружается ✓


Playwright
     │
     ▼
diariodarepublica.pt
     │
     ├── запрос приходит от automation
     ├── отличаются browser signals / fingerprint
     ├── challenge/JS detection
     └── страница не проходит инициализацию ✗
Я бы сначала проверил вот это

Если у тебя сейчас примерно:

const browser = await chromium.launch({
    headless: true
});

const page = await browser.newPage();

await page.goto('https://diariodarepublica.pt/dr/home');

то не надо сразу пытаться "маскировать" Playwright. Сначала нужно выяснить, на каком этапе ломается загрузка.

Попробуй диагностический вариант:

const browser = await chromium.launch({
    headless: false,
});

const context = await browser.newContext();

const page = await context.newPage();

page.on('request', req => {
    console.log('REQ', req.method(), req.url());
});

page.on('response', async res => {
    if (res.status() >= 400) {
        console.log('HTTP', res.status(), res.url());
    }
});

page.on('requestfailed', req => {
    console.log('FAILED', req.url(), req.failure());
});

page.on('console', msg => {
    console.log('CONSOLE', msg.type(), msg.text());
});

page.on('pageerror', err => {
    console.log('PAGE ERROR', err.message);
});

await page.goto(
    'https://diariodarepublica.pt/dr/home',
    {
        waitUntil: 'domcontentloaded',
        timeout: 60000
    }
);

console.log('URL:', page.url());
console.log('TITLE:', await page.title());
console.log(
    'HTML:',
    (await page.locator('body').innerText()).slice(0, 2000)
);

await page.screenshot({
    path: 'dr-debug.png',
    fullPage: true
});

Особенно важен dr-debug.png и вывод HTTP ... / FAILED ....

Если там будет, например, 403, 429, challenge-страница или редирект на другой URL — это практически сразу покажет причину.

Ещё один важный тест

Запусти не headless, с обычным Chromium:

headless: false

Если:

headless: false → работает
headless: true → не работает

то проблема почти наверняка связана с headless/automation detection.

Если оба не работают, тогда надо смотреть network/HTTP/TLS/JS.