$ErrorActionPreference = 'Stop'
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
if ($version -notmatch '^[0-9a-z.-]+$') { throw 'Invalid version' }
$archive = Join-Path $PWD "MeaningCompiler-$version.zip"
if (Test-Path -LiteralPath $archive) { throw 'Archive already exists' }
$mapping = [ordered]@{'MeaningCompiler.html'='dist/MeaningCompiler.html';'START-HERE.txt'='START-HERE.txt';'RUN.md'='RUN.md'}
foreach ($file in Get-ChildItem dist -Recurse -File | Sort-Object FullName) {
    if ($file.Name -eq 'MeaningCompiler.html') { continue }
    $path = [IO.Path]::GetRelativePath($PWD.Path, $file.FullName).Replace('\','/')
    if($path -notmatch '^dist/(assets/[a-zA-Z0-9_.-]+|sw.js|index.html|LICENSES.txt)$') { throw "Unexpected asset $path" }
    $mapping[$path]=$path
}
if (@(Get-Content evaluation/records.csv).Count -ne 1) { throw 'Record template must be empty' }
foreach ($file in Get-ChildItem evaluation -File | Sort-Object FullName) {
    if ($file.Name -match '^(README.md|records.csv|(composition|methods|missing)-[123].csv)$') {
        $path='evaluation/'+$file.Name
        $mapping[$path]=$path
    }
}
$z=[IO.Compression.ZipFile]::Open($archive,'Create')
try {
    foreach ($item in $mapping.GetEnumerator()) {
        $member = $z.CreateEntry($item.Key)
        $member.LastWriteTime = [DateTimeOffset]::new(2026,12,14,0,0,0,[TimeSpan]::Zero)
        $stream = $member.Open()
        try {
            $source = [IO.File]::OpenRead((Resolve-Path $item.Value).Path)
            try { $source.CopyTo($stream) } finally { $source.Dispose() }
        } finally { $stream.Dispose() }
    }
} finally { $z.Dispose() }
$z=[IO.Compression.ZipFile]::OpenRead($archive)
try {
    if ($z.Entries.Count -ne $mapping.Count) { throw 'Entry count mismatch' }
    foreach ($entry in $z.Entries) {
        $stream=$entry.Open()
        try { $hash=(Get-FileHash -Algorithm SHA256 -InputStream $stream).Hash } finally { $stream.Dispose() }
        if ($hash -ne (Get-FileHash -Algorithm SHA256 -LiteralPath $mapping[$entry.FullName]).Hash) { throw $entry.FullName }
    }
    Write-Output "$($z.Entries.Count) entries verified against local files"
} finally { $z.Dispose() }
Write-Output "ZIP SHA256 $((Get-FileHash $archive).Hash)"
