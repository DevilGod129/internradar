# Compares secret values in .env.local against Git history and tracked files.
# Prints variable names and a verdict only, never the values.
$secretNames = '(KEY|TOKEN|SECRET|PASSWORD|WEBHOOK)'
$leaks = 0
$checked = 0

Get-Content .env.local | ForEach-Object {
  $line = $_.Trim()
  if ($line -eq '' -or $line.StartsWith('#')) { return }
  if ($line -match '^(?:export\s+)?([A-Za-z0-9_]+)\s*=\s*(.*)$') {
    $name = $matches[1]
    $val = $matches[2].Trim().Trim('"').Trim("'")
    if ($name -notmatch $secretNames -or $val.Length -lt 8) { return }

    $needles = @($val)
    if ($val -match '/') { $needles += ($val.TrimEnd('/') -split '/')[-1] }   # webhook token on its own

    $verdict = 'clean'
    foreach ($n in $needles) {
      if ($n.Length -lt 8) { continue }
      $hist = git log --all --oneline "-S$n"
      git grep -q -F -e $n 2>$null
      $inFiles = ($LASTEXITCODE -eq 0)
      if ($hist) { $verdict = 'LEAK IN HISTORY' }
      if ($inFiles) { $verdict = 'LEAK IN CURRENT FILES' }
    }
    $script:checked++
    if ($verdict -ne 'clean') { $script:leaks++ }
    '{0,-30} {1}' -f $name, $verdict
  }
}
"checked $checked secret(s), $leaks problem(s)"