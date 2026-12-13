$ErrorActionPreference = 'Stop'
& node (Join-Path $PSScriptRoot 'install.cjs') @args
exit $LASTEXITCODE
