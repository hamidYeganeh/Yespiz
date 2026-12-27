# From the Yespiz workspace root. Only source and app-specific lock files.
$ErrorActionPreference = 'Stop'
$include = @('docs/yespiz','.gitignore')
$extras = @{
    application = @('.npmrc','public','scripts','next.config.ts','vercel.ts')
    frontend = @('public','index.html','postcss.config.cjs','tailwind.config.cjs','tsconfig.node.json','vite.config.ts','vercel.ts')
    backend = @('browser-test/markets.mjs','browser-test/package.json','browser-test/package-lock.json','test','scripts','migrations','compose.yaml','nest-cli.json','tsconfig.build.json','vitest.config.ts','vitest.config.e2e.ts','vercel.json','.vercelignore')
    yesride = @('public','next.config.ts','vercel.ts')
}
foreach ($app in $extras.Keys) {
    foreach ($entry in @('src','.env.example','.gitignore','package.json','package-lock.json','tsconfig.json') + $extras[$app]) {
        $file = "apps/$app/$entry"
        if (!(Test-Path -LiteralPath $file)) {throw "Required file missing $file"}
        $include += $file
    }
}
$target='docs/Yespiz-Vercel.zip'
tar.exe -a -cf $target --exclude '*.apk' --exclude '*.dump' --exclude '*.tsbuildinfo' --exclude '*.pem' --exclude '*.key' --exclude '.env' --exclude '.env.local' @include
if ($LASTEXITCODE) {throw 'Failed to package sources'}
$files=tar.exe -tf $target
if ($LASTEXITCODE -or ($files -match '(^|/)(\.env(?!\.example$)|\.git/|node_modules/|\.temp/|dist/|\.next/|\.vercel/)|\.(pem|key|dump|apk)$')) {throw 'Unexpected file in archive'}
foreach ($app in $extras.Keys) {
    if ($files -notcontains "apps/$app/package-lock.json") {throw 'Missing lockfile'}
}
Get-Item -LiteralPath $target | Select-Object Name,Length
