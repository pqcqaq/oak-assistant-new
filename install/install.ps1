$ErrorActionPreference = 'Stop'
& node (Join-Path $PSScriptRoot 'install.cjs')
exit $LASTEXITCODE
