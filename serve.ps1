$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -LiteralPath $root
$firebaseCli = Join-Path $root "node_modules\.bin\firebase.cmd"
if (-not (Test-Path -LiteralPath $firebaseCli)) {
    throw "Firebase CLI is missing. Run npm install in the project directory first."
}

Write-Output "Starting the Firebase emulators and Nike storefront at http://127.0.0.1:5000"
& $firebaseCli emulators:start --only auth,firestore,functions,hosting,storage
if ($LASTEXITCODE -ne 0) {
    throw "Firebase emulators exited with code $LASTEXITCODE."
}
